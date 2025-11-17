const ToolExecutor = require('./toolExecutor');

class TrivyScanner {
  constructor(scanId, imageName) {
    this.scanId = scanId;
    this.imageName = imageName;
    this.executor = new ToolExecutor(scanId, null);
  }

  async scanImage() {
    try {
      const outputPath = this.executor.getOutputPath('trivy_image', 'json');

      const command = [
        'trivy',
        'image',
        '--scanners', 'vuln,secret,misconfig',
        '--ignore-unfixed',
        '--format', 'json',
        '-o', outputPath,
        this.imageName
      ];

      const result = await this.executor.executeCommand(command, { timeout: 900000 }); // 15 minutes

      let json = '';
      try {
        json = await this.executor.readFileFromContainer(outputPath);
      } catch (fileError) {
        // Try to get JSON from stdout if file read fails
        json = result.output || result.error || '';
      }
      
      // Aggressive cleanup of JSON - remove binary data and extract valid JSON
      if (typeof json === 'string' && json.length > 0) {
        // Remove BOM and leading non-printable characters
        json = json.replace(/^\uFEFF/, '');
        json = json.replace(/^[^\x20-\x7E]+/, '');
        
        // Remove all non-printable characters except newlines, tabs, and carriage returns
        // This removes binary data embedded in the JSON
        json = json.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F]/g, '');
        
        // Find the JSON object boundaries - look for first { and matching last }
        const firstBrace = json.indexOf('{');
        if (firstBrace !== -1) {
          // Find the matching closing brace by counting braces
          let braceCount = 0;
          let lastBrace = -1;
          let inString = false;
          let escapeNext = false;
          
          for (let i = firstBrace; i < json.length; i++) {
            const char = json[i];
            
            if (escapeNext) {
              escapeNext = false;
              continue;
            }
            
            if (char === '\\') {
              escapeNext = true;
              continue;
            }
            
            if (char === '"' && !escapeNext) {
              inString = !inString;
              continue;
            }
            
            if (!inString) {
              if (char === '{') braceCount++;
              if (char === '}') {
                braceCount--;
                if (braceCount === 0) {
                  lastBrace = i;
                  break;
                }
              }
            }
          }
          
          if (lastBrace !== -1 && lastBrace > firstBrace) {
            json = json.substring(firstBrace, lastBrace + 1);
          } else {
            // Fallback: use last } if brace counting fails
            const fallbackLastBrace = json.lastIndexOf('}');
            if (fallbackLastBrace > firstBrace) {
              json = json.substring(firstBrace, fallbackLastBrace + 1);
            }
          }
        }
        
        // Final cleanup: remove any remaining problematic patterns
        // Remove binary-like patterns that might have slipped through
        // But preserve valid JSON escape sequences
        // Replace control characters in strings with escaped versions or remove them
        // This handles cases where control chars are in string values
        json = json.replace(/([^\\])[\x00-\x1F]/g, (match, prefix) => {
          // If it's a control character, try to escape it or remove it
          const charCode = match.charCodeAt(1);
          // Keep common whitespace characters
          if (charCode === 0x09 || charCode === 0x0A || charCode === 0x0D) {
            return match; // Keep tab, newline, carriage return
          }
          // Remove other control characters
          return prefix;
        });
        
        // Remove any remaining non-printable characters except whitespace
        json = json.replace(/[^\x20-\x7E\n\r\t]/g, '');
        
        json = json.trim();
      }

      return {
        success: true,
        exitCode: result.exitCode,
        raw: json
      };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
}

module.exports = TrivyScanner;



