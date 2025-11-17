import React, { useEffect, useState } from 'react';
import { Upload, Plus, Download, CheckCircle, AlertCircle, X, Play } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface ImageUploadProps {
  setupData: any;
  setSetupData: (data: any) => void;
  onNext: () => void;
}

const ImageUpload: React.FC<ImageUploadProps> = ({ setupData, setSetupData, onNext }) => {
  const [registryUrl, setRegistryUrl] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [runningImages, setRunningImages] = useState<Set<string>>(new Set());
  const [uploadingFiles, setUploadingFiles] = useState<Set<string>>(new Set());
  const [uploadProgress, setUploadProgress] = useState<Record<string, string>>({});
  const [imagesWithRunningContainers, setImagesWithRunningContainers] = useState<Set<string>>(new Set());
  const { token } = useAuth();

  // Check if an image has running containers
  const checkImageRunningStatus = async (imageName: string) => {
    try {
      if (!token) return false;
      const encodedName = encodeURIComponent(imageName);
      const resp = await fetch(`http://localhost:3001/api/images/${encodedName}/containers`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!resp.ok) return false;
      const data = await resp.json();
      return data.running || false;
    } catch (e) {
      return false;
    }
  };

  // Fetch real Docker images and place into setupData.images
  const refreshDockerImages = async () => {
    try {
      if (!token) return;
      const resp = await fetch('http://localhost:3001/api/images', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!resp.ok) return;
      const data = await resp.json();
      const mapped = (data || []).map((img: any) => ({
        id: img.id || img.Id,
        name: (img.repoTags && img.repoTags[0]) || (img.RepoTags && img.RepoTags[0]) || (img.id || '').slice(0, 12),
        size: img.size || img.Size || 0,
        status: 'complete',
        progress: 100
      }));
      setSetupData((prev: any) => ({ ...prev, images: mapped }));
      
      // Check which images have running containers
      const runningSet = new Set<string>();
      await Promise.all(mapped.map(async (img: any) => {
        const isRunning = await checkImageRunningStatus(img.name);
        if (isRunning) {
          runningSet.add(img.name);
        }
      }));
      setImagesWithRunningContainers(runningSet);
    } catch (e) {
      // ignore
    }
  };

  useEffect(() => {
    refreshDockerImages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    const files = Array.from(e.dataTransfer.files);
    handleFiles(files);
  };

  const handleFiles = async (files: File[]) => {
    if (!token) {
      alert('Please log in to upload images');
      return;
    }
    
    const errors: string[] = [];
    const successes: string[] = [];
    
    for (const file of files) {
      setUploadingFiles(prev => new Set(prev).add(file.name));
      setUploadProgress(prev => ({ ...prev, [file.name]: 'Uploading file...' }));
      
      try {
        // Upload
        const form = new FormData();
        form.append('image', file);
        setUploadProgress(prev => ({ ...prev, [file.name]: 'Uploading to server...' }));
        
        const uploadResp = await fetch('http://localhost:3001/api/upload-image', {
          method: 'POST',
          headers: { 'Authorization': `Bearer ${token}` },
          body: form
        });
        
        if (!uploadResp.ok) {
          const errorData = await uploadResp.json().catch(() => ({ error: 'Upload failed' }));
          errors.push(`${file.name}: ${errorData.error || 'Upload failed'}`);
          setUploadingFiles(prev => {
            const next = new Set(prev);
            next.delete(file.name);
            return next;
          });
          setUploadProgress(prev => {
            const next = { ...prev };
            delete next[file.name];
            return next;
          });
          continue;
        }
        
        const uploadJson = await uploadResp.json();
        const filename = uploadJson.filename;

        // Load into Docker
        setUploadProgress(prev => ({ ...prev, [file.name]: 'Loading into Docker...' }));
        const loadResp = await fetch('http://localhost:3001/api/images/load', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify({ filename })
        });
        
        if (!loadResp.ok) {
          const errorData = await loadResp.json().catch(() => ({ error: 'Failed to load image' }));
          errors.push(`${file.name}: ${errorData.error || 'Failed to load into Docker'}`);
          setUploadingFiles(prev => {
            const next = new Set(prev);
            next.delete(file.name);
            return next;
          });
          setUploadProgress(prev => {
            const next = { ...prev };
            delete next[file.name];
            return next;
          });
          continue;
        }
        
        setUploadProgress(prev => ({ ...prev, [file.name]: 'Complete!' }));
        successes.push(file.name);
        
        // Clear progress after a moment
      setTimeout(() => {
          setUploadingFiles(prev => {
            const next = new Set(prev);
            next.delete(file.name);
            return next;
          });
          setUploadProgress(prev => {
            const next = { ...prev };
            delete next[file.name];
            return next;
          });
      }, 2000);
      
      // Refresh running status after container starts
      await refreshDockerImages();
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : 'Unknown error';
        errors.push(`${file.name}: ${errorMsg}`);
        console.error('Error processing file:', file.name, e);
        setUploadingFiles(prev => {
          const next = new Set(prev);
          next.delete(file.name);
          return next;
        });
        setUploadProgress(prev => {
          const next = { ...prev };
          delete next[file.name];
          return next;
        });
      }
    }
    
    // Show results
    if (successes.length > 0) {
      alert(`Successfully uploaded ${successes.length} image(s):\n${successes.join('\n')}`);
    }
    if (errors.length > 0) {
      alert(`Failed to upload ${errors.length} image(s):\n${errors.join('\n')}`);
    }
    
    // Refresh authoritative list from Docker
    await refreshDockerImages();
  };

  const handlePullImage = async () => {
    if (!token) {
      alert('Please log in to pull images');
      return;
    }
    
    if (!registryUrl.trim()) {
      alert('Please enter an image name (e.g., nginx:latest or docker.io/library/nginx:latest)');
      return;
    }
    
    try {
      const imageName = registryUrl.trim();
      const pullResp = await fetch('http://localhost:3001/api/images/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ image: imageName })
      });
      
      if (!pullResp.ok) {
        const errorData = await pullResp.json().catch(() => ({ error: 'Failed to pull image' }));
        alert(`Failed to pull image: ${errorData.error || 'Unknown error'}`);
        return;
      }
      
      const result = await pullResp.json();
      alert(`Successfully pulled image: ${imageName}`);
    setRegistryUrl('');
      await refreshDockerImages();
    } catch (e) {
      const errorMsg = e instanceof Error ? e.message : 'Unknown error';
      alert(`Error pulling image: ${errorMsg}`);
      console.error('Error pulling image:', e);
    }
  };

  const removeImage = (id: number) => {
    setSetupData({
      ...setupData,
      images: setupData.images.filter((img: any) => img.id !== id)
    });
  };

  // Get default port mapping for common images (smart detection)
  const getDefaultPorts = async (imageName: string): Promise<Record<string, number>> => {
    if (!token) {
      // Fallback if no token
      return getFallbackPorts(imageName);
    }

    try {
      // Step 1: Try to get exposed ports from image inspection
      const encodedName = encodeURIComponent(imageName);
      const response = await fetch(`http://localhost:3001/api/images/${encodedName}/inspect`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      
      if (response.ok) {
        const data = await response.json();
        if (data.exposedPorts && data.exposedPorts.length > 0) {
          // Use the first exposed port
          const containerPort = data.exposedPorts[0]; // e.g., "80/tcp"
          const portNum = parseInt(containerPort.split('/')[0]);
          
          // Map to a safe host port (avoid conflicts with common services)
          const hostPort = getSafeHostPort(portNum);
          
          return { [containerPort]: hostPort };
        }
      }
    } catch (e) {
      console.log('Could not inspect image, using fallback defaults:', e);
    }
    
    // Step 2: Fallback to smart defaults based on image name
    return getFallbackPorts(imageName);
  };

  // Fallback port detection based on image name patterns
  const getFallbackPorts = (imageName: string): Record<string, number> => {
    const lowerName = imageName.toLowerCase();
    if (lowerName.includes('dvwa') || lowerName.includes('web-dvwa')) {
      return { '80/tcp': 8080 };
    }
    if (lowerName.includes('juice-shop')) {
      return { '3000/tcp': 3000 };
    }
    if (lowerName.includes('postgres')) {
      return { '5432/tcp': 5433 }; // Use 5433 to avoid conflict with docker-compose db
    }
    if (lowerName.includes('redis')) {
      return { '6379/tcp': 6380 }; // Use 6380 to avoid conflict with docker-compose redis
    }
    if (lowerName.includes('mysql') || lowerName.includes('mariadb')) {
      return { '3306/tcp': 3307 }; // Use 3307 to avoid conflicts
    }
    if (lowerName.includes('mongodb')) {
      return { '27017/tcp': 27018 }; // Use 27018 to avoid conflicts
    }
    if (lowerName.includes('nginx') || lowerName.includes('apache') || lowerName.includes('httpd')) {
      return { '80/tcp': 8080 };
    }
    // Default: try port 80
    return { '80/tcp': 8080 };
  };

  // Get a safe host port that avoids conflicts
  const getSafeHostPort = (containerPort: number): number => {
    // Common port mappings to avoid conflicts
    const portMappings: Record<number, number> = {
      80: 8080,
      443: 8443,
      3000: 3000,
      5432: 5433, // PostgreSQL
      6379: 6380, // Redis
      3306: 3307, // MySQL
      27017: 27018, // MongoDB
      22: 2222, // SSH
      8080: 8081,
      8443: 8444
    };
    
    return portMappings[containerPort] || containerPort;
  };

  const handleRunContainer = async (imageName: string) => {
    if (!token || runningImages.has(imageName)) return;
    
    setRunningImages(prev => new Set(prev).add(imageName));
    setUploadProgress(prev => ({ ...prev, [imageName]: 'Detecting ports...' }));
    
    try {
      // Get ports using smart detection (now async)
      setUploadProgress(prev => ({ ...prev, [imageName]: 'Detecting ports...' }));
      const ports = await getDefaultPorts(imageName);
      
      setUploadProgress(prev => ({ ...prev, [imageName]: 'Creating container...' }));
      const containerName = `armoureye-${imageName.replace(/[^a-zA-Z0-9]/g, '-')}-${Date.now()}`;
      
      setUploadProgress(prev => ({ ...prev, [imageName]: 'Starting container...' }));
      const response = await fetch('http://localhost:3001/api/containers/run', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          image: imageName,
          name: containerName,
          ports: ports
        })
      });
      
      if (response.ok) {
        const result = await response.json();
        setUploadProgress(prev => ({ ...prev, [imageName]: 'Complete!' }));
        
        // Show success message with port info
        const portInfo = Object.entries(ports).map(([containerPort, hostPort]) => 
          `${containerPort} → ${hostPort}`
        ).join(', ');
        alert(`Container started successfully!\nName: ${result.name}\nStatus: ${result.status}\nPorts: ${portInfo}\n\nYou can now see it as a target in the Orchestrator tab.`);
        
        // Clear progress after a moment
        setTimeout(() => {
          setUploadProgress(prev => {
            const next = { ...prev };
            delete next[imageName];
            return next;
          });
        }, 2000);
        
        // Refresh running status after container starts
        await refreshDockerImages();
      } else {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error', details: '' }));
        const errorMsg = errorData.error || 'Unknown error';
        const errorDetails = errorData.details ? `\n\nDetails: ${errorData.details}` : '';
        alert(`Failed to start container: ${errorMsg}${errorDetails}`);
        setUploadProgress(prev => {
          const next = { ...prev };
          delete next[imageName];
          return next;
        });
      }
    } catch (error) {
      console.error('Error running container:', error);
      alert(`Error starting container: ${error instanceof Error ? error.message : 'Unknown error'}`);
      setUploadProgress(prev => {
        const next = { ...prev };
        delete next[imageName];
        return next;
      });
    } finally {
      setRunningImages(prev => {
        const next = new Set(prev);
        next.delete(imageName);
        return next;
      });
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-semibold text-white mb-2">Upload Docker Images</h2>
        <p className="text-gray-400">Upload Dockerfiles, .tar images, or pull from a registry</p>
      </div>

      {/* File Upload Area */}
      <div className="space-y-6">
        <div
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-all duration-200 ${
            dragActive
              ? 'border-accent bg-accent/10'
              : 'border-gray-600 hover:border-gray-500'
          }`}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
        >
          <Upload className="w-12 h-12 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-white mb-2">
            Drop files here or click to upload
          </h3>
          <p className="text-gray-400 mb-4">
            Supports Dockerfiles, .tar images, and .zip archives
          </p>
          <input
            type="file"
            multiple
            accept=".tar,.zip,.dockerfile,Dockerfile"
            onChange={(e) => e.target.files && handleFiles(Array.from(e.target.files))}
            className="hidden"
            id="file-upload"
          />
          <label
            htmlFor="file-upload"
            className="inline-flex items-center px-4 py-2 bg-accent hover:bg-accent-dark text-white rounded-lg cursor-pointer transition-colors"
          >
            <Plus className="w-4 h-4 mr-2" />
            Select Files
          </label>
        </div>

        {/* Registry Pull */}
        <div className="bg-gray-850 rounded-xl p-6">
          <h3 className="text-lg font-medium text-white mb-4">Pull from Registry</h3>
          <div className="flex space-x-3">
            <input
              type="text"
              placeholder="registry.example.com/image:tag"
              value={registryUrl}
              onChange={(e) => setRegistryUrl(e.target.value)}
              className="flex-1 px-4 py-2 bg-secondary border border-gray-600 rounded-lg text-white placeholder-gray-400 focus:outline-none focus:border-accent"
            />
            <button
              onClick={handlePullImage}
              disabled={!registryUrl.trim()}
              className="px-6 py-2 bg-cyan hover:bg-cyan-light disabled:bg-gray-600 disabled:cursor-not-allowed text-white rounded-lg transition-colors flex items-center"
            >
              <Download className="w-4 h-4 mr-2" />
              Pull
            </button>
          </div>
        </div>
      </div>

      {/* Uploaded Images List */}
      {setupData.images.length > 0 ? (
        <div className="bg-gray-850 rounded-xl p-6">
          <h3 className="text-lg font-medium text-white mb-4">Uploaded Images</h3>
          <div className="space-y-3">
            {setupData.images.map((image: any) => (
              <div key={image.id} className="flex items-center space-x-4 p-3 bg-secondary rounded-lg">
                <div className="flex-shrink-0">
                  {image.status === 'complete' ? (
                    <CheckCircle className="w-5 h-5 text-success" />
                  ) : image.status === 'error' ? (
                    <AlertCircle className="w-5 h-5 text-error" />
                  ) : (
                    <div className="w-5 h-5 border-2 border-accent border-t-transparent rounded-full animate-spin"></div>
                  )}
                </div>
                
                <div className="flex-1 min-w-0">
                  <p className="text-white font-medium truncate">{image.name}</p>
                  <div className="flex items-center space-x-2 mt-1">
                    {image.size && (
                      <span className="text-gray-400 text-sm">{formatFileSize(image.size)}</span>
                    )}
                    {uploadProgress[image.name] ? (
                      <span className="text-sm font-medium text-accent">
                        {uploadProgress[image.name]}
                      </span>
                    ) : (
                    <span className={`text-sm font-medium ${
                      image.status === 'complete' ? 'text-success' :
                      image.status === 'error' ? 'text-error' :
                      'text-accent'
                    }`}>
                      {image.status === 'uploading' ? 'Uploading...' :
                       image.status === 'pulling' ? 'Pulling...' :
                       image.status === 'complete' ? 'Ready' :
                       'Failed'}
                    </span>
                    )}
                  </div>
                  
                  {(image.status === 'uploading' || image.status === 'pulling' || uploadingFiles.has(image.name) || uploadProgress[image.name]) && (
                    <div className="w-full bg-gray-700 rounded-full h-1.5 mt-2">
                      <div 
                        className="bg-accent h-1.5 rounded-full transition-all duration-300 animate-pulse"
                        style={{ width: uploadProgress[image.name] ? '100%' : `${image.progress || 50}%` }}
                      ></div>
                    </div>
                  )}
                </div>
                
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => handleRunContainer(image.name)}
                    disabled={runningImages.has(image.name) || image.status !== 'complete' || imagesWithRunningContainers.has(image.name)}
                    className={`flex-shrink-0 px-3 py-1.5 disabled:bg-gray-600 disabled:cursor-not-allowed text-white rounded-lg transition-colors flex items-center text-sm ${
                      imagesWithRunningContainers.has(image.name) 
                        ? 'bg-success hover:bg-success/80' 
                        : 'bg-cyan hover:bg-cyan-light'
                    }`}
                    title={imagesWithRunningContainers.has(image.name) ? "Container is already running" : "Run container from this image"}
                  >
                    {runningImages.has(image.name) ? (
                      <>
                        <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                        Running...
                      </>
                    ) : imagesWithRunningContainers.has(image.name) ? (
                      <>
                        <div className="w-2 h-2 bg-white rounded-full mr-1.5 animate-pulse"></div>
                        Running
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 mr-1.5" />
                        Run
                      </>
                    )}
                  </button>
                <button
                  onClick={() => removeImage(image.id)}
                  className="flex-shrink-0 p-1 text-gray-400 hover:text-error transition-colors"
                    title="Remove image from list"
                >
                  <X className="w-4 h-4" />
                </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-gray-850 rounded-xl p-6">
          <h3 className="text-lg font-medium text-white mb-2">Uploaded Images</h3>
          <p className="text-gray-400 text-sm">
            Only the images you upload or pull through this setup will appear here. Upload an image or pull from a registry to get started.
          </p>
        </div>
      )}

    </div>
  );
};

export default ImageUpload;