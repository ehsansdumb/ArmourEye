import React, { useState, memo } from 'react';
import TargetList from '../components/scan/TargetList';
import ScanManager from '../components/scan/ScanProfile';
import LogPanel from '../components/scan/LogPanel';
import ProgressTracker from '../components/scan/ProgressTracker';

const ScanPage: React.FC = () => {
  const [selectedTarget, setSelectedTarget] = useState<any>(null);
  const [currentScanId, setCurrentScanId] = useState<string | null>(null);

  const handleTargetSelect = (target: any) => {
    setSelectedTarget(target);
  };

  const handleScanStarted = (scanId: string) => {
    setCurrentScanId(scanId);
  };

  const handleScanStopped = () => {
    setCurrentScanId(null);
  };

  return (
    <div className="space-y-8 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Orchestrator</h1>
          <p className="text-gray-400 mt-2">Configure and monitor AI-driven penetration tests</p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
        {/* Left Column - Configuration */}
        <div className="xl:col-span-1 space-y-6">
          <TargetList onTargetSelect={handleTargetSelect} />
          <ScanManager 
            selectedTarget={selectedTarget} 
            onScanStarted={handleScanStarted}
            onScanStopped={handleScanStopped}
          />
        </div>

        {/* Right Column - Monitoring */}
        <div className="xl:col-span-2 space-y-6">
          <ProgressTracker scanId={currentScanId} />
          <LogPanel scanId={currentScanId} />
        </div>
      </div>
    </div>
  );
};

export default ScanPage;