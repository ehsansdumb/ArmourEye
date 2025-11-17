import React, { useState, useEffect, useMemo, useRef } from 'react';
import { CheckCircle, Circle, Clock, Zap } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface ProgressTrackerProps {
  scanId?: string;
}

const ProgressTracker: React.FC<ProgressTrackerProps> = ({ scanId }) => {
  const [scanData, setScanData] = useState<any>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const previousDataRef = useRef<string>('');
  const { token } = useAuth();

  // Default steps for when no scan is active
  const defaultSteps = [
    { id: 1, name: 'Analysis', status: 'pending', description: 'AI analysis and target assessment' },
    { id: 2, name: 'Reconnaissance', status: 'pending', description: 'Network reconnaissance with Nmap' },
    { id: 3, name: 'Vulnerability Scanning', status: 'pending', description: 'Vulnerability detection and enumeration' },
    { id: 4, name: 'Exploitation', status: 'pending', description: 'Vulnerability exploitation attempts' },
    { id: 5, name: 'Reporting', status: 'pending', description: 'Report generation and analysis' },
  ];

  // Fetch scan data
  useEffect(() => {
    if (!scanId || !token) {
      setScanData(null);
      previousDataRef.current = '';
      setIsInitialLoading(false);
      return;
    }

    // Reset when scanId changes
    setScanData(null);
    previousDataRef.current = '';
    setIsInitialLoading(true);

    let intervalId: NodeJS.Timeout | null = null;
    let isMounted = true;

    const fetchScanData = async () => {
      if (!isMounted) return;
      
      // Only show loading on initial fetch
      if (isInitialLoading) {
        setIsInitialLoading(true);
      }
      
      try {
        const response = await fetch(`http://localhost:3001/api/scan/${scanId}`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (response.ok) {
          const data = await response.json();
          if (isMounted) {
            // Only update state if data actually changed to prevent unnecessary re-renders
            const dataString = JSON.stringify(data);
            if (dataString !== previousDataRef.current) {
              previousDataRef.current = dataString;
              setScanData(data);
            }
            setIsInitialLoading(false);
          }
        } else if (response.status === 404) {
          // Scan not found (stopped/completed/removed) - stop polling
          const errorData = await response.json().catch(() => ({ error: 'Scan not found' }));
          if (isMounted) {
            console.log('Scan not found, stopping polling:', errorData.error);
            setScanData(null);
            previousDataRef.current = '';
            setIsInitialLoading(false);
            // Clear the interval to stop polling
            if (intervalId) {
              clearInterval(intervalId);
              intervalId = null;
            }
          }
        } else {
          const errorText = await response.text();
          if (isMounted) {
            console.error('Failed to fetch scan data:', errorText);
            setIsInitialLoading(false);
          }
        }
      } catch (error) {
        if (isMounted) {
          console.error('Error fetching scan data:', error);
          setIsInitialLoading(false);
        }
      }
    };

    fetchScanData();
    intervalId = setInterval(fetchScanData, 3000); // Poll every 3 seconds
    
    return () => {
      isMounted = false;
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [scanId, token]);

  // Generate steps based on scan data - memoized to prevent recalculation
  const steps = useMemo(() => {
    if (!scanData) return defaultSteps;

    const phases = [
      { id: 1, name: 'Analysis', phase: 'analysis' },
      { id: 2, name: 'Reconnaissance', phase: 'reconnaissance' },
      { id: 3, name: 'Vulnerability Scanning', phase: 'vulnerability_scanning' },
      { id: 4, name: 'Finalizing', phase: 'finalizing' }
    ];

    return phases.map(phase => {
      let status = 'pending';
      
      if (scanData.currentPhase === phase.phase) {
        status = 'current';
      } else if (scanData.phases && scanData.phases.some((p: any) => p.phase === phase.phase)) {
        status = 'completed';
      }

      const descriptions: { [key: string]: string } = {
        'analysis': 'AI analysis and target assessment',
        'reconnaissance': 'Network reconnaissance with Nmap',
        'vulnerability_scanning': 'Vulnerability detection and enumeration',
        'finalizing': 'Finalizing scan results'
      };

      return {
        id: phase.id,
        name: phase.name,
        status: status,
        description: descriptions[phase.phase] || 'Processing...'
      };
    });
  }, [scanData]);

  const getStepIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="w-6 h-6 text-success" />;
      case 'current':
        return <Zap className="w-6 h-6 text-accent animate-pulse" />;
      default:
        return <Circle className="w-6 h-6 text-gray-600" />;
    }
  };

  const getStepColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'border-success bg-success/10';
      case 'current':
        return 'border-accent bg-accent/10';
      default:
        return 'border-gray-600';
    }
  };

  const completedSteps = useMemo(() => 
    steps.filter(step => step.status === 'completed').length,
    [steps]
  );
  const totalSteps = steps.length;
  const progressPercentage = useMemo(() => 
    scanData ? scanData.progress : 0,
    [scanData]
  );

  return (
    <div className="bg-secondary rounded-xl border border-gray-700 p-6">
      <div className="flex items-center space-x-2 mb-6">
        <Clock className="w-5 h-5 text-accent" />
        <h2 className="text-xl font-semibold text-white">Scan Progress</h2>
        {scanData && (
          <span className="ml-auto text-sm text-gray-400">
            {scanData.status === 'running' ? 'Running' : 
             scanData.status === 'paused' ? 'Paused' : 
             scanData.status === 'completed' ? 'Completed' : 
             scanData.status === 'error' ? 'Error' : 'Unknown'}
          </span>
        )}
      </div>

      {isInitialLoading && !scanData && (
        <div className="mb-4 p-3 bg-gray-850 rounded-lg">
          <div className="flex items-center space-x-2">
            <div className="w-2 h-2 bg-accent rounded-full animate-pulse"></div>
            <span className="text-sm text-gray-300">Loading scan data...</span>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {steps.map((step, index) => (
          <div key={step.id} className="relative">
            <div className={`flex items-center p-4 rounded-lg border transition-all duration-200 ${getStepColor(step.status)}`}>
              <div className="flex-shrink-0">
                {getStepIcon(step.status)}
              </div>
              
              <div className="ml-4 flex-1">
                <div className="flex items-center justify-between">
                  <h3 className={`font-medium ${
                    step.status === 'completed' ? 'text-success' :
                    step.status === 'current' ? 'text-accent' :
                    'text-gray-400'
                  }`}>
                    {step.name}
                  </h3>
                  {step.status === 'current' && (
                    <div className="flex items-center space-x-2">
                      <div className="w-2 h-2 bg-accent rounded-full animate-pulse"></div>
                      <span className="text-accent text-sm font-medium">In Progress</span>
                    </div>
                  )}
                  {step.status === 'completed' && (
                    <span className="text-success text-sm font-medium">Completed</span>
                  )}
                </div>
                <p className="text-gray-400 text-sm mt-1">{step.description}</p>
                
                {step.status === 'current' && (
                  <div className="mt-3">
                    <div className="w-full bg-gray-700 rounded-full h-2">
                      <div 
                        className="bg-accent h-2 rounded-full animate-pulse" 
                        style={{ width: `${progressPercentage}%` }}
                      ></div>
                    </div>
                    <p className="text-accent text-xs mt-1">
                      {scanData?.currentPhase === 'analysis' ? 'AI analyzing target...' :
                       scanData?.currentPhase === 'reconnaissance' ? 'Running Nmap scan...' :
                       scanData?.currentPhase === 'vulnerability_scanning' ? 'Running vulnerability scans...' :
                       scanData?.currentPhase === 'finalizing' ? 'Finalizing results...' :
                       'Processing...'}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Connection Line */}
            {index < steps.length - 1 && (
              <div className="absolute left-[1.5rem] top-[4.5rem] w-px h-4 bg-gray-600"></div>
            )}
          </div>
        ))}
      </div>

      {/* Overall Progress */}
      <div className="mt-6 pt-6 border-t border-gray-700">
        <div className="flex items-center justify-between mb-2">
          <span className="text-gray-300 font-medium">Overall Progress</span>
          <span className="text-accent font-bold">
            {scanData ? `${completedSteps}/${totalSteps} Steps` : 'No active scan'}
          </span>
        </div>
        <div className="w-full bg-gray-700 rounded-full h-3">
          <div 
            className="bg-gradient-to-r from-accent to-success h-3 rounded-full transition-all duration-500" 
            style={{ width: scanData ? `${progressPercentage}%` : '0%' }}
          ></div>
        </div>
        {scanData && (
          <div className="mt-2 text-sm text-gray-400">
            Progress: {progressPercentage}% • 
            {scanData.startTime && (
              <span> Started: {new Date(scanData.startTime).toLocaleTimeString()}</span>
            )}
            {scanData.duration && (
              <span> • Duration: {Math.round(scanData.duration / 1000)}s</span>
            )}
        </div>
        )}
      </div>
    </div>
  );
};

export default React.memo(ProgressTracker);