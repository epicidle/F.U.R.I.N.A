// Live Color Detection from Video Stream
export class LiveColorDetection {
    constructor(videoElementId, updateCallback) {
        this.video = document.getElementById(videoElementId);
        this.canvas = document.createElement('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.updateCallback = updateCallback;
        this.isRunning = false;
        this.detectionInterval = null;
        this.isImageElement = false;
    }

    start(intervalMs = 2000) {
        if (this.isRunning) return;
        
        if (!this.video) {
            console.error('Video/Image element not found');
            return;
        }

        this.isRunning = true;
        
        // Check if it's an image element (MJPEG stream) or video element
        this.isImageElement = this.video.tagName.toLowerCase() === 'img';
        console.log('Starting color detection, element type:', this.video.tagName, 'isImage:', this.isImageElement);

        // Enable CORS for image element
        if (this.isImageElement) {
            this.video.crossOrigin = 'anonymous';
            console.log('Set crossOrigin to anonymous');
        }

        if (this.isImageElement) {
            // For image elements (MJPEG streams)
            if (this.video.complete && this.video.naturalWidth > 0) {
                console.log('Image already loaded, starting detection');
                this.setupCanvas();
                this.startDetection(intervalMs);
            } else {
                console.log('Waiting for image to load...');
                this.video.addEventListener('load', () => {
                    console.log('Image loaded');
                    this.setupCanvas();
                    this.startDetection(intervalMs);
                }, { once: true });
                
                // Fallback: Force start after 2 seconds for MJPEG streams
                setTimeout(() => {
                    if (!this.detectionInterval) {
                        console.log('Force starting detection for image stream');
                        this.setupCanvas();
                        this.startDetection(intervalMs);
                    }
                }, 2000);
            }
        } else {
            // For video elements
            if (this.video.readyState >= 2) {
                console.log('Video already loaded, starting detection');
                this.setupCanvas();
                this.startDetection(intervalMs);
            } else {
                console.log('Waiting for video to load...');
                const startWhenReady = () => {
                    console.log('Video loaded, readyState:', this.video.readyState);
                    this.setupCanvas();
                    this.startDetection(intervalMs);
                };

                this.video.addEventListener('loadeddata', startWhenReady, { once: true });
                this.video.addEventListener('canplay', startWhenReady, { once: true });
                
                setTimeout(() => {
                    if (!this.detectionInterval) {
                        console.log('Force starting detection after timeout');
                        this.setupCanvas();
                        this.startDetection(intervalMs);
                    }
                }, 3000);
            }
        }
    }

    setupCanvas() {
        // For image elements, use naturalWidth/Height, for video use videoWidth/Height
        if (this.isImageElement) {
            this.canvas.width = this.video.naturalWidth || this.video.width || 640;
            this.canvas.height = this.video.naturalHeight || this.video.height || 480;
        } else {
            this.canvas.width = this.video.videoWidth || 640;
            this.canvas.height = this.video.videoHeight || 480;
        }
        console.log('Canvas setup:', this.canvas.width, 'x', this.canvas.height);
    }

    startDetection(intervalMs) {
        console.log('Detection interval started');
        
        // Try immediate detection
        this.attemptDetection();
        
        // Then set up interval
        this.detectionInterval = setInterval(() => {
            this.attemptDetection();
        }, intervalMs);
    }

    attemptDetection() {
        // For image elements, check if image has loaded and has dimensions
        const isReady = this.isImageElement 
            ? (this.video.complete && this.video.naturalWidth > 0)
            : (this.video.readyState >= 2);

        if (isReady) {
            const color = this.detectWaterColor();
            console.log('Color detected:', color);
            if (this.updateCallback) {
                this.updateCallback(color);
            }
        } else {
            const statusMsg = this.isImageElement 
                ? `Image not ready, complete: ${this.video.complete}, width: ${this.video.naturalWidth}`
                : `Video not ready yet, readyState: ${this.video.readyState}`;
            console.log(statusMsg);
            
            // Send a default value so UI isn't stuck
            if (this.updateCallback) {
                this.updateCallback({ 
                    name: 'Loading...', 
                    rgb: { r: 0, g: 0, b: 0 }, 
                    confidence: 0 
                });
            }
        }
    }

    detectWaterColor() {
        try {
            // Ensure canvas has valid dimensions
            if (this.canvas.width === 0 || this.canvas.height === 0) {
                this.setupCanvas();
            }

            // Draw current video frame to canvas
            this.ctx.drawImage(this.video, 0, 0, this.canvas.width, this.canvas.height);

            // Get center region of the image (where water typically is)
            const centerX = this.canvas.width / 2;
            const centerY = this.canvas.height / 2;
            const sampleSize = 100; // Sample a 100x100 pixel area

            const imageData = this.ctx.getImageData(
                centerX - sampleSize / 2,
                centerY - sampleSize / 2,
                sampleSize,
                sampleSize
            );

            // Calculate average RGB values
            let r = 0, g = 0, b = 0;
            const pixels = imageData.data;
            const totalPixels = pixels.length / 4;

            for (let i = 0; i < pixels.length; i += 4) {
                r += pixels[i];
                g += pixels[i + 1];
                b += pixels[i + 2];
            }

            r = Math.round(r / totalPixels);
            g = Math.round(g / totalPixels);
            b = Math.round(b / totalPixels);

            // Determine water color based on RGB values
            return this.classifyColor(r, g, b);

        } catch (error) {
            console.error('Color detection error:', error);
            return { name: 'Unknown', rgb: { r: 0, g: 0, b: 0 }, confidence: 0 };
        }
    }

    classifyColor(r, g, b) {
        const result = {
            rgb: { r, g, b },
            name: 'Clear',
            confidence: 0
        };

        // Calculate color dominance
        const total = r + g + b;
        if (total === 0) {
            result.name = 'Unknown';
            return result;
        }

        const rPercent = (r / total) * 100;
        const gPercent = (g / total) * 100;
        const bPercent = (b / total) * 100;

        // Red tide detection (reddish-brown water)
        // Red should be dominant, with some green/brown tones
        if (r > g && r > b) {
            const redDominance = rPercent - Math.max(gPercent, bPercent);
            
            // Strong red with brownish tint indicates red tide
            if (redDominance > 5 && r > 100 && g > 50) {
                result.name = 'Red';
                result.confidence = Math.min(redDominance / 15, 1) * 100;
                return result;
            }
        }

        // Green water detection (algae, nutrients)
        // Green should be more dominant than red and blue
        if (g > r && g > b) {
            const greenDominance = gPercent - Math.max(rPercent, bPercent);
            
            if (greenDominance > 5 && g > 100) {
                result.name = 'Green';
                result.confidence = Math.min(greenDominance / 15, 1) * 100;
                return result;
            }
        }

        // Clear/Blue water (normal)
        // Blue should be relatively higher, or colors are balanced
        if (b >= r && b >= g) {
            result.name = 'Clear';
            result.confidence = 75;
        } else if (Math.abs(rPercent - gPercent) < 10 && Math.abs(gPercent - bPercent) < 10) {
            // Balanced colors indicate clear water
            result.name = 'Clear';
            result.confidence = 80;
        } else {
            result.name = 'Clear';
            result.confidence = 50;
        }

        return result;
    }

    stop() {
        if (this.detectionInterval) {
            clearInterval(this.detectionInterval);
            this.detectionInterval = null;
        }
        this.isRunning = false;
    }

    getDebugInfo() {
        // Returns a canvas preview for debugging (optional)
        return this.canvas;
    }
}
