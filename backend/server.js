const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { exec } = require('child_process');
const { promisify } = require('util');
const Docker = require('dockerode');
const ScanManager = require('./scanners/scanManager');
const userImageStore = require('./utils/userImageStore');
require('dotenv').config();

const execAsync = promisify(exec);

const app = express();
const PORT = process.env.PORT || 3001;

// JWT Secret (in production, use environment variable)
const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';

// Helper function to get Docker client based on platform
function getDockerClient() {
  if (process.platform === 'win32') {
    // Windows uses named pipe
    return new Docker({ socketPath: '//./pipe/docker_engine' });
  }
  // Linux/Mac uses Unix socket
  return new Docker({ socketPath: '/var/run/docker.sock' });
}

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  console.log('Created uploads directory:', uploadsDir);
}

// Initialize ScanManager
const scanManager = new ScanManager();

// Middleware - CORS configuration
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:5174',
    'http://localhost:3000',
    'http://localhost:8080',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:8080'
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json());
app.use(express.static(uploadsDir));

// In-memory user storage (replace with database later)
const users = [
  {
    id: 1,
    username: 'admin',
    password: '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', // "password"
    role: 'admin'
  },
  {
    id: 2,
    username: 'analyst',
    password: '$2a$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', // "password"
    role: 'analyst'
  }
];

// File upload configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Use absolute path to ensure consistency
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 1024 * 1024 * 1024 // 1GB limit
  },
  fileFilter: (req, file, cb) => {
    // Only allow Docker image files
    if (file.mimetype === 'application/x-tar' || 
        file.originalname.match(/\.(tar|tar\.gz|zip)$/)) {
      cb(null, true);
    } else {
      cb(new Error('Only Docker image files (.tar, .tar.gz, .zip) are allowed!'), false);
    }
  }
});

// Authentication middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(403).json({ error: 'Invalid token' });
    }
    req.user = user;
    next();
  });
};

// Routes

// Login endpoint
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }

    // Find user
    const user = users.find(u => u.username === username);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Check password
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Generate JWT token
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Verify token endpoint
app.get('/api/auth/verify', authenticateToken, (req, res) => {
  res.json({ user: req.user });
});

// Upload Docker image endpoint
app.post('/api/upload-image', authenticateToken, upload.single('image'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    // Here you would typically:
    // 1. Save file metadata to database
    // 2. Optionally run docker load to import the image
    // 3. Return success response

    res.json({
      message: 'Image uploaded successfully',
      filename: req.file.filename,
      originalName: req.file.originalname,
      size: req.file.size
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed' });
  }
});

function extractLoadedImageTags(output = '') {
  return output
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => /^Loaded image:?/i.test(line))
    .map(line => line.replace(/^Loaded image:?/i, '').trim())
    .filter(Boolean);
}

const SYSTEM_IMAGE_PATTERNS = [
  /^armoureye-scanner/i,
  /^armoureye-api/i,
  /^armour-eye-api/i,
  /^kalilinux\/kali-rolling/i,
  /^redis(?::|@|$)/i,
  /^postgres(?::|@|$)/i,
  /^caddy(?::|@|$)/i
];

function isSystemImage(repoTags = []) {
  return repoTags.some(tag => SYSTEM_IMAGE_PATTERNS.some(pattern => pattern.test(tag)));
}

// Get uploaded images
app.get('/api/images', authenticateToken, async (req, res) => {
  try {
    const docker = getDockerClient();
    const images = await docker.listImages();
    const repoTagSet = userImageStore.getRepoTagSet();
    const imageIdSet = userImageStore.getImageIdSet();
    
    const filteredImages = images.filter(img => {
      const tags = img.RepoTags || [];
      const hasTaggedMatch = tags.some(tag => repoTagSet.has(tag));
      const hasIdMatch = imageIdSet.has(img.Id);
      if (hasTaggedMatch || hasIdMatch) {
        return true;
      }
      return !isSystemImage(tags);
    });

    const imageList = filteredImages.map((img) => ({
      id: img.Id,
      Id: img.Id,
      name: (img.RepoTags && img.RepoTags[0]) || img.Id.substring(0, 12),
      repoTags: img.RepoTags || [],
      RepoTags: img.RepoTags || [],
      size: img.Size || 0,
      Size: img.Size || 0,
      createdAt: img.Created,
      Created: img.Created
    }));
    
    res.json(imageList);
  } catch (error) {
    console.error('Error listing images:', error);
    res.status(500).json({ error: 'Failed to list images' });
  }
});

// Helper function to check if Docker is available
async function checkDockerAvailable() {
  try {
    await execAsync('docker --version');
    // Try to ping Docker daemon
    await execAsync('docker ps');
    return true;
  } catch (error) {
    return false;
  }
}

// Load Docker image from uploaded file
app.post('/api/images/load', authenticateToken, async (req, res) => {
  try {
    const { filename } = req.body;
    
    if (!filename) {
      return res.status(400).json({ error: 'Filename is required' });
    }
    
    // Check if Docker is available
    const dockerAvailable = await checkDockerAvailable();
    if (!dockerAvailable) {
      return res.status(503).json({ 
        error: 'Docker is not available',
        message: 'Please make sure Docker Desktop is running. On Windows, start Docker Desktop and wait for it to fully initialize.',
        hint: 'Check if Docker Desktop is running in your system tray or try running "docker ps" in a terminal to verify Docker is accessible.'
      });
    }
    
    // Use the same uploadsDir path that multer uses
    const filePath = path.join(uploadsDir, filename);
    
    // Check if file exists
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ 
        error: `File not found: ${filePath}`,
        searchedPath: filePath,
        uploadsDir: uploadsDir
      });
    }
    
    // Use docker load command via child process (more reliable)
    // This works on both Windows and Linux
    const dockerLoadCommand = `docker load -i "${filePath}"`;
    
    console.log(`Loading Docker image from: ${filePath}`);
    
    try {
      const { stdout, stderr } = await execAsync(dockerLoadCommand, {
        maxBuffer: 10 * 1024 * 1024 // 10MB buffer for large images
      });
      
      if (stderr && !stderr.includes('Loaded image')) {
        console.warn('Docker load stderr:', stderr);
      }
      
      console.log('Docker image loaded successfully');
      console.log('Output:', stdout || stderr);
      const combinedOutput = `${stdout || ''}\n${stderr || ''}`;
      const loadedTags = extractLoadedImageTags(combinedOutput);
      if (loadedTags.length > 0) {
        await userImageStore.addImagesFromRepoTags(loadedTags);
      }
      
      res.json({
        message: 'Image loaded successfully',
        filename: filename,
        output: stdout || stderr
      });
    } catch (execError) {
      console.error('Docker load command error:', execError);
      
      // Check if it's actually a success (docker load sometimes outputs to stderr)
      if (execError.stderr && execError.stderr.includes('Loaded image')) {
        const combinedOutput = `${execError.stdout || ''}\n${execError.stderr || ''}`;
        const loadedTags = extractLoadedImageTags(combinedOutput);
        if (loadedTags.length > 0) {
          await userImageStore.addImagesFromRepoTags(loadedTags);
        }
        res.json({
          message: 'Image loaded successfully',
          filename: filename,
          output: execError.stderr
        });
      } else {
        // Provide more helpful error messages
        let errorMessage = 'Failed to load Docker image';
        let errorDetails = execError.stderr || execError.message || '';
        
        if (errorDetails.includes('dockerDesktopLinuxEngine') || errorDetails.includes('pipe')) {
          errorMessage = 'Docker Desktop is not running or not accessible';
          errorDetails = 'Please start Docker Desktop and wait for it to fully initialize before uploading images.';
        } else if (errorDetails.includes('permission denied') || errorDetails.includes('access denied')) {
          errorMessage = 'Permission denied when accessing Docker';
          errorDetails = 'Make sure Docker Desktop is running and you have the necessary permissions.';
        }
        
        res.status(500).json({ 
          error: errorMessage,
          details: errorDetails,
          originalError: execError.message
        });
      }
    }
  } catch (error) {
    console.error('Image load error:', error);
    res.status(500).json({ 
      error: error.message || 'Failed to load image',
      details: error.stderr || error.stdout || ''
    });
  }
});

// Pull Docker image from registry
app.post('/api/images/pull', authenticateToken, async (req, res) => {
  try {
    const { image } = req.body;
    
    if (!image) {
      return res.status(400).json({ error: 'Image name is required' });
    }
    
    const docker = getDockerClient();
    
    // Pull the image
    const pullStream = await docker.pull(image);
    
    // Wait for the pull to complete
    await new Promise((resolve, reject) => {
      docker.modem.followProgress(pullStream, (err, output) => {
        if (err) {
          console.error('Docker pull error:', err);
          reject(err);
        } else {
          console.log('Docker image pulled successfully:', output);
          resolve(output);
        }
      });
    });
    
    await userImageStore.addImagesFromRepoTags([image]);
    
    res.json({
      message: 'Image pulled successfully',
      image: image
    });
  } catch (error) {
    console.error('Image pull error:', error);
    res.status(500).json({ error: error.message || 'Failed to pull image' });
  }
});

// Get running containers as targets
app.get('/api/targets', authenticateToken, async (req, res) => {
  try {
    const docker = getDockerClient();
    
    // Get all running containers
    const allContainers = await docker.listContainers({ 
      all: false // Only running containers
    });
    
    // Filter out the scanner container itself
    const containers = allContainers.filter(container => {
      const names = container.Names || [];
      return !names.some(name => name.includes('armoureye-scanner'));
    });
    
    // Transform containers to target format
    const targets = await Promise.all(containers.map(async (container) => {
      try {
        // Get detailed container info
        const containerObj = docker.getContainer(container.Id);
        const containerInfo = await containerObj.inspect();
        
        // Extract IP address (from default bridge network or first network)
        let ip = null;
        const networks = containerInfo.NetworkSettings?.Networks || {};
        const networkNames = Object.keys(networks);
        
        if (networkNames.length > 0) {
          // Try to get IP from bridge network first, otherwise use first network
          const bridgeNetwork = networks.bridge || networks[networkNames[0]];
          ip = bridgeNetwork?.IPAddress || null;
        }
        
        // Extract ports
        const ports = [];
        const portBindings = containerInfo.NetworkSettings?.Ports || {};
        Object.entries(portBindings).forEach(([containerPort, hostBindings]) => {
          if (hostBindings && hostBindings.length > 0) {
            const hostPort = hostBindings[0].HostPort;
            ports.push(`${hostPort}:${containerPort}`);
          }
        });
        
        // Get image name
        const imageName = container.Image || containerInfo.Config?.Image || 'unknown';
        
        return {
          id: container.Id,
          name: containerInfo.Name?.replace(/^\//, '') || container.Names?.[0]?.replace(/^\//, '') || container.Id.substring(0, 12),
          image: imageName,
          status: containerInfo.State?.Status || container.Status || 'unknown',
          networks: networkNames,
          ports: ports,
          ip: ip
        };
      } catch (error) {
        console.error(`Error processing container ${container.Id}:`, error);
        // Return basic info if inspection fails
        return {
          id: container.Id,
          name: container.Names?.[0]?.replace(/^\//, '') || container.Id.substring(0, 12),
          image: container.Image || 'unknown',
          status: container.Status || 'unknown',
          networks: [],
          ports: [],
          ip: null
        };
      }
    }));
    
    res.json(targets);
  } catch (error) {
    console.error('Error listing targets:', error);
    res.status(500).json({ error: error.message || 'Failed to list targets' });
  }
});

// Run Docker container from image
app.post('/api/containers/run', authenticateToken, async (req, res) => {
  try {
    const { image, name, ports } = req.body;
    
    if (!image) {
      return res.status(400).json({ error: 'Image name is required' });
    }
    
    // Check if Docker is available
    const dockerAvailable = await checkDockerAvailable();
    if (!dockerAvailable) {
      return res.status(503).json({ 
        error: 'Docker is not available',
        message: 'Please make sure Docker Desktop is running.'
      });
    }
    
    const docker = getDockerClient();
    
    // Prepare port bindings
    const portBindings = {};
    const exposedPorts = {};
    
    if (ports && typeof ports === 'object') {
      Object.entries(ports).forEach(([containerPort, hostPort]) => {
        const [port, protocol = 'tcp'] = containerPort.split('/');
        exposedPorts[containerPort] = {};
        portBindings[containerPort] = [{
          HostPort: hostPort.toString()
        }];
      });
    }
    
    // Create container configuration
    const containerConfig = {
      Image: image,
      name: name || `armoureye-${Date.now()}`,
      ExposedPorts: exposedPorts,
      HostConfig: {
        PortBindings: portBindings,
        RestartPolicy: { Name: 'unless-stopped' }
      }
    };
    
    console.log('Creating container with config:', JSON.stringify(containerConfig, null, 2));
    
    // Create the container
    const container = await docker.createContainer(containerConfig);
    
    // Start the container
    await container.start();
    
    // Get container info
    const containerInfo = await container.inspect();
    
    res.json({
      success: true,
      name: containerInfo.Name.replace(/^\//, ''), // Remove leading slash
      id: containerInfo.Id,
      status: containerInfo.State.Status,
      ports: containerInfo.NetworkSettings.Ports || {}
    });
  } catch (error) {
    console.error('Error running container:', error);
    
    let errorMessage = 'Failed to start container';
    let errorDetails = error.message || 'Unknown error';
    
    // Provide more specific error messages
    if (error.message && error.message.includes('No such image')) {
      errorMessage = 'Docker image not found';
      errorDetails = `The image "${req.body.image}" does not exist. Please make sure the image is loaded or pulled first.`;
    } else if (error.message && error.message.includes('port is already allocated')) {
      errorMessage = 'Port already in use';
      errorDetails = 'One or more of the requested ports are already in use. Please choose different ports.';
    } else if (error.message && error.message.includes('name is already in use')) {
      errorMessage = 'Container name already exists';
      errorDetails = 'A container with this name already exists. Please choose a different name.';
    }
    
    res.status(500).json({ 
      error: errorMessage,
      details: errorDetails,
      originalError: error.message
    });
  }
});

// Get running containers for a specific image
app.get('/api/images/:imageName/containers', authenticateToken, async (req, res) => {
  try {
    const { imageName } = req.params;
    const docker = getDockerClient();
    
    // Get all running containers
    const containers = await docker.listContainers({ all: false });
    
    // Filter containers that use this image
    const matchingContainers = containers.filter(container => {
      const containerImage = container.Image || '';
      return containerImage === imageName || containerImage.startsWith(imageName + ':');
    });
    
    res.json({
      running: matchingContainers.length > 0,
      count: matchingContainers.length,
      containers: matchingContainers.map(c => ({
        id: c.Id,
        name: (c.Names || [])[0]?.replace(/^\//, ''),
        status: c.Status
      }))
    });
  } catch (error) {
    console.error('Error checking running containers:', error);
    res.status(500).json({ error: error.message || 'Failed to check running containers' });
  }
});

// Stop and remove a container
app.delete('/api/containers/:containerId', authenticateToken, async (req, res) => {
  try {
    const { containerId } = req.params;
    const docker = getDockerClient();
    
    const container = docker.getContainer(containerId);
    
    // Stop the container if it's running
    try {
      const containerInfo = await container.inspect();
      if (containerInfo.State.Running) {
        await container.stop();
      }
    } catch (stopError) {
      // Container might already be stopped, continue
      if (!stopError.message?.includes('not running')) {
        console.warn('Error stopping container:', stopError);
      }
    }
    
    // Remove the container
    await container.remove();
    
    res.json({
      success: true,
      message: 'Container stopped and removed successfully'
    });
  } catch (error) {
    console.error('Error removing container:', error);
    
    let errorMessage = 'Failed to remove container';
    if (error.message?.includes('No such container')) {
      errorMessage = 'Container not found';
    } else if (error.message?.includes('is running')) {
      errorMessage = 'Container is still running';
    }
    
    res.status(500).json({ 
      error: errorMessage,
      details: error.message || 'Unknown error'
    });
  }
});

// Inspect Docker image to get exposed ports
app.get('/api/images/:imageName/inspect', authenticateToken, async (req, res) => {
  try {
    const docker = getDockerClient();
    const imageName = decodeURIComponent(req.params.imageName);
    
    // Try to find the image by name or ID
    const images = await docker.listImages();
    let targetImage = null;
    
    // First, try exact match with RepoTags
    for (const img of images) {
      if (img.RepoTags && img.RepoTags.some(tag => tag === imageName || tag.includes(imageName))) {
        targetImage = img;
        break;
      }
    }
    
    // If not found, try partial match
    if (!targetImage) {
      for (const img of images) {
        if (img.Id.startsWith(imageName) || imageName.startsWith(img.Id.substring(0, 12))) {
          targetImage = img;
          break;
        }
      }
    }
    
    if (!targetImage) {
      return res.status(404).json({ error: 'Image not found' });
    }
    
    // Inspect the image
    const imageObj = docker.getImage(targetImage.Id);
    const imageInfo = await imageObj.inspect();
    
    // Extract exposed ports from image config
    const exposedPorts = imageInfo.Config.ExposedPorts 
      ? Object.keys(imageInfo.Config.ExposedPorts)
      : [];
    
    res.json({
      imageId: targetImage.Id,
      imageName: (targetImage.RepoTags && targetImage.RepoTags[0]) || targetImage.Id.substring(0, 12),
      exposedPorts: exposedPorts,
      labels: imageInfo.Config.Labels || {},
      config: {
        exposedPorts: exposedPorts,
        env: imageInfo.Config.Env || [],
        cmd: imageInfo.Config.Cmd || [],
        entrypoint: imageInfo.Config.Entrypoint || []
      }
    });
  } catch (error) {
    console.error('Image inspection error:', error);
    res.status(500).json({ error: error.message || 'Failed to inspect image' });
  }
});

// Start scan endpoint
app.post('/api/scan/start', authenticateToken, async (req, res) => {
  try {
    const { targetId, profile } = req.body;
    
    if (!targetId) {
      return res.status(400).json({ error: 'Target ID is required' });
    }
    
    const docker = getDockerClient();
    
    // Get container info to extract IP
    let targetIp = null;
    let targetData = {};
    
    try {
      const container = docker.getContainer(targetId);
      const containerInfo = await container.inspect();
      
      // Get IP from network settings
      const networks = containerInfo.NetworkSettings?.Networks || {};
      const bridgeNetwork = networks.bridge || networks[Object.keys(networks)[0]];
      targetIp = bridgeNetwork?.IPAddress || null;
      
      // Get port information
      const ports = [];
      const portBindings = containerInfo.NetworkSettings?.Ports || {};
      Object.entries(portBindings).forEach(([containerPort, hostBindings]) => {
        if (hostBindings && hostBindings.length > 0) {
          const [port, protocol = 'tcp'] = containerPort.split('/');
          ports.push({
            number: parseInt(port),
            protocol: protocol,
            state: 'open'
          });
        }
      });
      
      targetData = {
        name: containerInfo.Name?.replace(/^\//, '') || targetId.substring(0, 12),
        image: containerInfo.Config?.Image || 'unknown',
        ports: ports
      };
    } catch (error) {
      console.error('Error getting container info:', error);
      return res.status(404).json({ error: 'Target container not found' });
    }
    
    if (!targetIp) {
      return res.status(400).json({ error: 'Could not determine target IP address' });
    }
    
    // Start the scan
    const scanProfile = profile || 'misconfigs';
    const result = await scanManager.startScan(targetId, targetIp, scanProfile, targetData);
    
    res.json({
      scanId: result.scanId,
      status: result.status,
      message: 'Scan started successfully'
    });
  } catch (error) {
    console.error('Scan start error:', error);
    res.status(500).json({ error: error.message || 'Failed to start scan' });
  }
});

// Get scan status
app.get('/api/scan/:scanId', authenticateToken, (req, res) => {
  try {
  const { scanId } = req.params;
    const scanStatus = scanManager.getScanStatus(scanId);
    
    if (!scanStatus) {
      return res.status(404).json({ error: 'Scan not found' });
    }
  
  res.json({
      scanId: scanStatus.scanId,
      status: scanStatus.status,
      progress: scanStatus.progress || 0,
      currentPhase: scanStatus.currentPhase || 'unknown',
      startTime: scanStatus.startTime,
      endTime: scanStatus.endTime,
      duration: scanStatus.duration,
      error: scanStatus.error
    });
  } catch (error) {
    console.error('Error getting scan status:', error);
    res.status(500).json({ error: 'Failed to get scan status' });
  }
});

// Get scan logs
app.get('/api/scan/:scanId/logs', authenticateToken, (req, res) => {
  try {
    const { scanId } = req.params;
    const logs = scanManager.getScanLogs(scanId);
    
    if (logs === null || logs === undefined) {
      return res.status(404).json({ error: 'Scan not found' });
    }
    
    res.json({ logs: logs || [] });
  } catch (error) {
    console.error('Error getting scan logs:', error);
    res.status(500).json({ error: 'Failed to get scan logs' });
  }
});

// Pause scan endpoint
app.post('/api/scan/:scanId/pause', authenticateToken, (req, res) => {
  try {
    const { scanId } = req.params;
    const success = scanManager.pauseScan(scanId);
    
    if (!success) {
      return res.status(404).json({ error: 'Scan not found or cannot be paused' });
    }
    
    res.json({ message: 'Scan paused successfully' });
  } catch (error) {
    console.error('Error pausing scan:', error);
    res.status(500).json({ error: 'Failed to pause scan' });
  }
});

// Resume scan endpoint
app.post('/api/scan/:scanId/resume', authenticateToken, (req, res) => {
  try {
    const { scanId } = req.params;
    const success = scanManager.resumeScan(scanId);
    
    if (!success) {
      return res.status(404).json({ error: 'Scan not found or cannot be resumed' });
    }
    
    res.json({ message: 'Scan resumed successfully' });
  } catch (error) {
    console.error('Error resuming scan:', error);
    res.status(500).json({ error: 'Failed to resume scan' });
  }
});

// Stop scan endpoint
app.post('/api/scan/:scanId/stop', authenticateToken, (req, res) => {
  try {
    const { scanId } = req.params;
    const success = scanManager.stopScan(scanId);
    
    if (!success) {
      return res.status(404).json({ error: 'Scan not found' });
    }
    
    res.json({ message: 'Scan stopped successfully' });
  } catch (error) {
    console.error('Error stopping scan:', error);
    res.status(500).json({ error: 'Failed to stop scan' });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Error handling middleware
app.use((error, req, res, next) => {
  console.error(error.stack);
  res.status(500).json({ error: 'Something went wrong!' });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
}); 