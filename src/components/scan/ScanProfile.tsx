import React, { useState } from 'react';
import { Settings, Play, Pause, Square, Zap, Shield, Search } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface ScanProfileProps {
  selectedTarget?: any;
  onScanStarted?: (scanId: string) => void;
  onScanStopped?: () => void;
}

const ScanManager: React.FC<ScanProfileProps> = ({ selectedTarget, onScanStarted, onScanStopped }) => {
  const [selectedProfile, setSelectedProfile] = useState('misconfigs');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [scanStatus, setScanStatus] = useState('idle'); // idle, running, paused
  const [currentScanId, setCurrentScanId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const { token } = useAuth();

  const profiles = [
    {
      id: 'misconfigs',
      name: 'Misconfigs Scan',
      icon: Shield,
      description: 'Surface misconfigurations, outdated packages, exposed services, and Docker Scout image issues',
      duration: '15-30 minutes',
      color: 'text-success'
    },
    {
      id: 'deeper',
      name: 'Deeper Scan',
      icon: Search,
      description: 'Deeper pen test with Docker Scout supply-chain analysis, SQLi, XSS, CSRF, auth abuse detection',
      duration: '1-3 hours',
      color: 'text-warning'
    }
  ];

  const handleStartScan = async () => {
    if (!selectedTarget || !token) {
      alert('Please select a target and ensure you are logged in');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('http://localhost:3001/api/scan/start', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          targetId: selectedTarget.id,
          profile: selectedProfile
        })
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData;
        try {
          errorData = JSON.parse(errorText);
        } catch {
          throw new Error(errorText || `HTTP ${response.status}: ${response.statusText}`);
        }
        throw new Error(errorData.error || 'Failed to start scan');
      }

      const result = await response.json();
      setCurrentScanId(result.scanId);
      setScanStatus('running');
      onScanStarted?.(result.scanId);
    } catch (error: any) {
      console.error('Start scan error:', error);
      alert(`Failed to start scan: ${error.message}`);
    } finally {
      setIsLoading(false);
    }
  };

  const handlePauseScan = async () => {
    if (!currentScanId || !token) return;

    try {
      const response = await fetch(`http://localhost:3001/api/scan/${currentScanId}/pause`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData;
        try {
          errorData = JSON.parse(errorText);
        } catch {
          throw new Error(errorText || `HTTP ${response.status}: ${response.statusText}`);
        }
        throw new Error(errorData.error || 'Failed to pause scan');
      }

      setScanStatus('paused');
    } catch (error: any) {
      console.error('Pause scan error:', error);
      alert(`Failed to pause scan: ${error.message}`);
    }
  };

  const handleResumeScan = async () => {
    if (!currentScanId || !token) return;

    try {
      const response = await fetch(`http://localhost:3001/api/scan/${currentScanId}/resume`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData;
        try {
          errorData = JSON.parse(errorText);
        } catch {
          throw new Error(errorText || `HTTP ${response.status}: ${response.statusText}`);
        }
        throw new Error(errorData.error || 'Failed to resume scan');
      }

      setScanStatus('running');
    } catch (error: any) {
      console.error('Resume scan error:', error);
      alert(`Failed to resume scan: ${error.message}`);
    }
  };

  const handleStopScan = async () => {
    if (!currentScanId || !token) return;

    try {
      const response = await fetch(`http://localhost:3001/api/scan/${currentScanId}/stop`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData;
        try {
          errorData = JSON.parse(errorText);
        } catch {
          throw new Error(errorText || `HTTP ${response.status}: ${response.statusText}`);
        }
        throw new Error(errorData.error || 'Failed to stop scan');
      }

      setScanStatus('idle');
      setCurrentScanId(null);
      onScanStopped?.(); // Notify parent to clear scanId
    } catch (error: any) {
      console.error('Stop scan error:', error);
      alert(`Failed to stop scan: ${error.message}`);
    }
  };

  return (
    <div className="bg-secondary rounded-xl border border-gray-700 p-6 space-y-8">
      {/* Scan Manager Section */}
      <div>
        <h2 className="text-xl font-semibold text-white mb-4">Scan Manager</h2>
        
        {/* Target Selection Indicator */}
        {selectedTarget ? (
          <div className="mb-4 p-3 bg-gray-850 rounded-lg">
            <div className="flex items-center space-x-2">
              <div className="w-2 h-2 bg-success rounded-full"></div>
              <span className="text-sm text-gray-300">
                Target: {selectedTarget.name} ({selectedTarget.ip})
              </span>
            </div>
          </div>
        ) : (
          <div className="mb-4 p-3 bg-gray-850 rounded-lg">
            <div className="flex items-center space-x-2">
              <div className="w-2 h-2 bg-gray-500 rounded-full"></div>
              <span className="text-sm text-gray-400">
                No target selected
              </span>
            </div>
          </div>
        )}
        {/* Scan Profile Selection */}
        <div className="space-y-3 mb-6">
          {profiles.map((profile) => (
            <label
              key={profile.id}
              className={`block p-4 rounded-lg border cursor-pointer transition-all duration-200 ${
                selectedProfile === profile.id
                  ? 'border-accent bg-accent/10'
                  : 'border-gray-600 hover:border-gray-500'
              }`}
            >
              <input
                type="radio"
                name="scanProfile"
                value={profile.id}
                checked={selectedProfile === profile.id}
                onChange={(e) => setSelectedProfile(e.target.value)}
                className="sr-only"
              />
              <div className="flex items-start space-x-3">
                <profile.icon className={`w-5 h-5 mt-0.5 ${profile.color}`} />
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-1">
                    <h3 className="text-white font-medium">{profile.name}</h3>
                    <span className="text-gray-400 text-sm">{profile.duration}</span>
                  </div>
                  <p className="text-gray-400 text-sm">{profile.description}</p>
                </div>
              </div>
            </label>
          ))}
        </div>
        {/* Advanced Settings Toggle */}
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="mt-2 flex items-center space-x-2 text-accent hover:text-accent-light transition-colors"
        >
          <Settings className="w-4 h-4" />
          <span className="text-sm">Advanced Settings</span>
        </button>
        {/* Advanced Settings Panel */}
        {showAdvanced && (
          <div className="mt-4 p-4 bg-gray-850 rounded-lg animate-fade-in">
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Concurrent Threads
                </label>
                <input
                  type="range"
                  min="1"
                  max="10"
                  defaultValue="5"
                  className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer slider"
                />
                <div className="flex justify-between text-xs text-gray-500 mt-1">
                  <span>1</span>
                  <span>10</span>
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Timeout (seconds)
                </label>
                <input
                  type="number"
                  defaultValue="30"
                  className="w-full px-3 py-2 bg-secondary border border-gray-600 rounded-lg text-white focus:outline-none focus:border-accent"
                />
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="aggressive"
                  className="w-4 h-4 text-accent border-gray-600 rounded focus:ring-accent focus:ring-2"
                />
                <label htmlFor="aggressive" className="text-sm text-gray-300">
                  Enable aggressive scanning
                </label>
              </div>
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="stealth"
                  defaultChecked
                  className="w-4 h-4 text-accent border-gray-600 rounded focus:ring-accent focus:ring-2"
                />
                <label htmlFor="stealth" className="text-sm text-gray-300">
                  Use stealth techniques
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
      {/* Scan Control Section (merged) */}
      <div>
        <div className="flex space-x-3">
          {scanStatus === 'idle' && (
            <button
              onClick={handleStartScan}
              disabled={isLoading || !selectedTarget}
              className="flex items-center space-x-2 px-6 py-3 bg-success hover:bg-success/80 text-white rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Play className="w-4 h-4" />
              <span>{isLoading ? 'Starting...' : 'Start Scan'}</span>
            </button>
          )}
          {scanStatus === 'running' && (
            <>
              <button
                onClick={handlePauseScan}
                className="flex items-center space-x-2 px-6 py-3 bg-warning hover:bg-warning/80 text-white rounded-lg font-medium transition-colors"
              >
                <Pause className="w-4 h-4" />
                <span>Pause</span>
              </button>
              <button
                onClick={handleStopScan}
                className="flex items-center space-x-2 px-6 py-3 bg-error hover:bg-error/80 text-white rounded-lg font-medium transition-colors"
              >
                <Square className="w-4 h-4" />
                <span>Stop</span>
              </button>
            </>
          )}
          {scanStatus === 'paused' && (
            <>
              <button
                onClick={handleResumeScan}
                className="flex items-center space-x-2 px-6 py-3 bg-success hover:bg-success/80 text-white rounded-lg font-medium transition-colors"
              >
                <Play className="w-4 h-4" />
                <span>Resume</span>
              </button>
              <button
                onClick={handleStopScan}
                className="flex items-center space-x-2 px-6 py-3 bg-error hover:bg-error/80 text-white rounded-lg font-medium transition-colors"
              >
                <Square className="w-4 h-4" />
                <span>Stop</span>
              </button>
            </>
          )}
        </div>
        {scanStatus !== 'idle' && (
          <div className="mt-4 p-3 bg-gray-850 rounded-lg">
            <div className="flex items-center space-x-2">
              <div className={`w-2 h-2 rounded-full animate-pulse ${
                scanStatus === 'running' ? 'bg-success' : 'bg-warning'
              }`}></div>
              <span className="text-sm text-gray-300">
                Scan {scanStatus} - {scanStatus === 'running' ? 'Actively scanning targets' : 'Scan paused'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ScanManager;