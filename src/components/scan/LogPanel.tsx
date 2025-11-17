import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Terminal, Download, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';

interface LogPanelProps {
  scanId?: string;
}

const LogPanel: React.FC<LogPanelProps> = ({ scanId }) => {
  const logRef = useRef<HTMLDivElement>(null);
  const [logs, setLogs] = useState<Array<{ id: number; timestamp: string; level: string; source: string; message: string; uniqueKey: string }>>([]);
  const [autoScroll, setAutoScroll] = useState(true);
  const [filter, setFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(false);
  const seenLogKeysRef = useRef<Set<string>>(new Set());
  const shouldAutoScrollRef = useRef<boolean>(true);
  const lastScrollHeightRef = useRef<number>(0);
  const { token } = useAuth();

  // Fetch real logs from API
  useEffect(() => {
    if (!scanId || !token) {
      setLogs([]);
      seenLogKeysRef.current.clear();
      return;
    }

    // Reset seen logs when scanId changes
    seenLogKeysRef.current.clear();
    setLogs([]);

    let intervalId: ReturnType<typeof setInterval> | null = null;
    let isMounted = true;

    const fetchLogs = async () => {
      if (!isMounted) return;
      
      setIsLoading(true);
      try {
        const response = await fetch(`http://localhost:3001/api/scan/${scanId}/logs`, {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (response.ok) {
          const data = await response.json();
          if (isMounted) {
            const formattedLogs = data.logs.map((log: any, index: number) => {
              // Create a unique key for each log entry
              const uniqueKey = `${log.timestamp}-${log.level}-${log.source}-${log.message.substring(0, 50)}-${index}`;
              return {
                id: index,
                timestamp: new Date(log.timestamp).toLocaleTimeString(),
                level: log.level || 'info',
                source: log.source || 'unknown',
                message: log.message,
                uniqueKey: uniqueKey
              };
            });
            
            // Only add logs we haven't seen before to prevent flickering
            const newLogs = formattedLogs.filter(log => !seenLogKeysRef.current.has(log.uniqueKey));
            
            if (newLogs.length > 0) {
              // Add new logs to seen set
              newLogs.forEach(log => seenLogKeysRef.current.add(log.uniqueKey));
              
              // Append only new logs to prevent full re-render
              setLogs(prevLogs => [...prevLogs, ...newLogs]);
            }
          }
        } else if (response.status === 404) {
          // Scan not found (stopped/completed/removed) - stop polling
          if (isMounted) {
            console.log('Scan not found, stopping log polling');
            const completionKey = `scan-completed-${Date.now()}`;
            setLogs([{
              id: 0,
              timestamp: new Date().toLocaleTimeString(),
              level: 'info',
              source: 'system',
              message: 'Scan completed or stopped. Log polling stopped.',
              uniqueKey: completionKey
            }]);
            // Clear the interval to stop polling
            if (intervalId) {
              clearInterval(intervalId);
              intervalId = null;
            }
            seenLogKeysRef.current.clear();
          }
        } else {
          const errorText = await response.text();
          if (isMounted) {
            console.error('Failed to fetch logs:', errorText);
          }
        }
      } catch (error) {
        if (isMounted) {
          console.error('Error fetching logs:', error);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    fetchLogs();
    intervalId = setInterval(fetchLogs, 2000); // Poll every 2 seconds
    
    return () => {
      isMounted = false;
      if (intervalId) {
        clearInterval(intervalId);
      }
    };
  }, [scanId, token]);

  useEffect(() => {
    // Only auto-scroll if auto-scroll is enabled and we have a log container
    if (autoScroll && logRef.current) {
      // Use requestAnimationFrame to ensure DOM has updated with new logs
      requestAnimationFrame(() => {
        if (logRef.current) {
          const element = logRef.current;
          
          // If the ref says user was at bottom, scroll to new bottom (content grew)
          // Otherwise, check if user is currently at bottom
          if (shouldAutoScrollRef.current) {
            // User was at bottom before new logs - scroll to new bottom
            element.scrollTop = element.scrollHeight;
            // Keep ref true since we're now at the new bottom
            shouldAutoScrollRef.current = true;
          } else {
            // User wasn't at bottom - check if they scrolled back to bottom
            const { scrollTop, scrollHeight, clientHeight } = element;
            const isAtBottom = scrollTop + clientHeight >= scrollHeight - 50;
            
            if (isAtBottom) {
              // User scrolled back to bottom - enable auto-scroll
              shouldAutoScrollRef.current = true;
              setAutoScroll(true);
            }
          }
        }
      });
    }
  }, [logs, autoScroll]);

  const getLogColor = (level: string) => {
    switch (level.toLowerCase()) {
      case 'info':
        return 'text-gray-300';
      case 'warn':
      case 'warning':
        return 'text-warning';
      case 'error':
        return 'text-error';
      case 'success':
        return 'text-success';
      default:
        return 'text-gray-300';
    }
  };

  const getLogBg = (level: string) => {
    switch (level.toLowerCase()) {
      case 'info':
        return 'bg-gray-850/50 border-gray-700';
      case 'warn':
      case 'warning':
        return 'bg-warning/10 border-warning/20';
      case 'error':
        return 'bg-error/10 border-error/20';
      case 'success':
        return 'bg-success/10 border-success/20';
      default:
        return 'bg-gray-850/50 border-gray-700';
    }
  };

  const filteredLogs = useMemo(() => 
    logs.filter(log => {
      if (filter === 'all') return true;
      const logLevel = log.level.toLowerCase();
      if (filter === 'warn') return logLevel === 'warn' || logLevel === 'warning';
      return logLevel === filter.toLowerCase();
    }),
    [logs, filter]
  );

  const clearLogs = () => {
    setLogs([]);
  };

  const downloadLogs = () => {
    const logText = logs.map(log => 
      `[${log.timestamp}] ${log.level.toUpperCase()}: ${log.message}`
    ).join('\n');
    
    const blob = new Blob([logText], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `scan-logs-${scanId || 'unknown'}-${new Date().toISOString().split('T')[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-secondary rounded-xl border border-gray-700 p-6 h-[600px] flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center space-x-2">
          <Terminal className="w-5 h-5 text-accent" />
          <h2 className="text-xl font-semibold text-white">Live Logs</h2>
        </div>
        
        <div className="flex items-center space-x-3">
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="px-3 py-1 bg-gray-850 border border-gray-600 rounded text-white text-sm focus:outline-none focus:border-accent"
          >
            <option value="all">All Logs</option>
            <option value="info">Info</option>
            <option value="warn">Warning</option>
            <option value="error">Error</option>
            <option value="success">Success</option>
          </select>
          
          <button
            onClick={clearLogs}
            className="p-2 text-gray-400 hover:text-white transition-colors"
            title="Clear logs"
          >
            <X className="w-4 h-4" />
          </button>
          
          <button
            onClick={downloadLogs}
            className="p-2 text-gray-400 hover:text-white transition-colors"
            title="Download logs"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div 
        ref={logRef}
        className="flex-1 bg-gray-900 rounded-lg p-4 overflow-y-auto font-mono text-sm space-y-1"
        onScroll={(e) => {
          const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
          // User is at bottom if within 50px of bottom
          const isAtBottom = scrollTop + clientHeight >= scrollHeight - 50;
          // Update ref immediately (no state update to avoid re-render)
          shouldAutoScrollRef.current = isAtBottom;
          // Only update state if it changed to avoid unnecessary re-renders
          if (autoScroll !== isAtBottom) {
            setAutoScroll(isAtBottom);
          }
        }}
      >
        {isLoading ? (
          <div className="text-center text-gray-500 mt-8">
            <Terminal className="w-8 h-8 mx-auto mb-2 opacity-50 animate-pulse" />
            <p>Loading scan logs...</p>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="text-center text-gray-500 mt-8">
            <Terminal className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p>{scanId ? 'Waiting for scan logs...' : 'No scan selected'}</p>
          </div>
        ) : (
          filteredLogs.map((log) => (
            <div key={log.uniqueKey} className={`p-3 rounded border ${getLogBg(log.level)}`}>
              <div className="flex items-start space-x-3">
                <div className="flex-shrink-0">
                  <span className="text-gray-500 text-xs font-mono">{log.timestamp}</span>
                </div>
                <div className="flex-shrink-0">
                  <span className={`text-xs font-bold uppercase px-2 py-0.5 rounded ${getLogColor(log.level)} bg-opacity-20`}>
                    {log.level}
                  </span>
                </div>
                <div className="flex-shrink-0">
                  <span className="text-cyan text-xs font-medium px-2 py-0.5 rounded bg-cyan/10">
                    {log.source}
                  </span>
                </div>
                <span className={`flex-1 text-sm ${getLogColor(log.level)}`}>
                  {log.message}
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center justify-between mt-4 pt-4 border-t border-gray-700">
        <div className="flex items-center space-x-2">
          <input
            type="checkbox"
            id="autoScroll"
            checked={autoScroll}
            onChange={(e) => setAutoScroll(e.target.checked)}
            className="w-4 h-4 text-accent border-gray-600 rounded focus:ring-accent focus:ring-2"
          />
          <label htmlFor="autoScroll" className="text-gray-300 text-sm">
            Auto-scroll
          </label>
        </div>
        
        <div className="text-gray-400 text-sm">
          {filteredLogs.length} {filter === 'all' ? 'total' : filter} entries
        </div>
      </div>
    </div>
  );
};

export default React.memo(LogPanel);