import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ImageFormat, ResizeMode, ConversionSettings, ImageItem } from './types';
import { Dropzone } from './components/Dropzone';
import { Button } from './components/Button';
import { generateSmartFilename } from './services/geminiService';
import JSZip from 'jszip';

const DEFAULT_SETTINGS: ConversionSettings = {
  format: ImageFormat.WEBP,
  quality: 0.9,
  resizeMode: ResizeMode.WEB_OPTIMIZED,
  width: 0,
  height: 0,
  maintainAspectRatio: true,
  fillBackground: '#ffffff',
  seoKeywords: '',
  optimizeForWeb: false,
};

const App: React.FC = () => {
  // Theme State
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  // Apply theme
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const toggleTheme = () => setDarkMode(!darkMode);

  // App State
  const [items, setItems] = useState<ImageItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [isProcessingAll, setIsProcessingAll] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const activeItem = items.find(i => i.id === activeId) || null;

  // Initialize settings from LocalStorage or Defaults
  const [settings, setSettings] = useState<ConversionSettings>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('pixelshift_settings');
      if (saved) {
        try {
          // Merge with default in case structure changes in future updates
          return { ...DEFAULT_SETTINGS, ...JSON.parse(saved) };
        } catch (e) {
          console.error("Failed to parse saved settings", e);
        }
      }
    }
    return DEFAULT_SETTINGS;
  });

  // Persist settings to LocalStorage whenever they change
  useEffect(() => {
    localStorage.setItem('pixelshift_settings', JSON.stringify(settings));
  }, [settings]);

  const [isNaming, setIsNaming] = useState(false);
  const [isNamingAll, setIsNamingAll] = useState(false);

  // Canvas Ref for processing
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Ref for the add more input
  const addMoreInputRef = useRef<HTMLInputElement>(null);

  // Handle File Selection
  const handleFilesSelect = (files: File[]) => {
    const newItems: ImageItem[] = [];
    let pending = files.length;

    files.forEach(file => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const id = Math.random().toString(36).substr(2, 9);
        newItems.push({
          id,
          file,
          originalUrl: url,
          originalWidth: img.width,
          originalHeight: img.height,
          processedUrl: null,
          isProcessing: false,
          generatedName: null,
        });
        pending--;
        if (pending === 0) {
            setItems(prev => {
                const combined = [...prev, ...newItems];
                if (!activeId && combined.length > 0) {
                    setActiveId(combined[0].id); // Set first as active if none
                    // Init width/height settings based on first image IF we are in CUSTOM mode and they aren't set
                    const first = combined[0];
                    if (settings.resizeMode === ResizeMode.CUSTOM && settings.width === 0) {
                         setSettings(s => ({ ...s, width: first.originalWidth, height: first.originalHeight }));
                    }
                }
                return combined;
            });
        }
      };
      img.src = url;
    });
  };

  // Drag and Drop Handlers for the main panel
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (items.length > 0) {
        setIsDraggingOver(true);
    }
  }, [items.length]);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files).filter((file: File) => file.type.startsWith('image/'));
      if (files.length > 0) {
        handleFilesSelect(files);
      }
    }
  }, [settings.resizeMode, settings.width]); // Add deps that might affect initial load logic if needed

  // Update width/height in UI when resize mode or active item changes
  useEffect(() => {
    if (!activeItem) return;

    if (settings.resizeMode === ResizeMode.ORIGINAL) {
      setSettings(s => ({ ...s, width: activeItem.originalWidth, height: activeItem.originalHeight }));
    } else if (settings.resizeMode === ResizeMode.WEB_OPTIMIZED) {
      // Visual feedback for the active item
      const isLandscape = activeItem.originalWidth > activeItem.originalHeight;
      setSettings(s => ({ 
          ...s, 
          width: isLandscape ? 1600 : 1200, 
          height: isLandscape ? 1200 : 1600 
      }));
    } else if (settings.resizeMode === ResizeMode.LANDSCAPE_WEB) {
      setSettings(s => ({ ...s, width: 1600, height: 1200 }));
    } else if (settings.resizeMode === ResizeMode.PORTRAIT_WEB) {
      setSettings(s => ({ ...s, width: 1200, height: 1600 }));
    }
  }, [settings.resizeMode, activeId, activeItem?.originalWidth, activeItem?.originalHeight]);

  // Core Processing Logic (Reusable)
  const processSingleImage = async (item: ImageItem): Promise<string | null> => {
    if (!item.originalUrl || !canvasRef.current) return null;

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = item.originalUrl;
    await new Promise((resolve) => { img.onload = resolve; });

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Determine target dimensions
    let targetWidth = settings.width;
    let targetHeight = settings.height;

    if (settings.resizeMode === ResizeMode.ORIGINAL) {
        targetWidth = item.originalWidth;
        targetHeight = item.originalHeight;
    } else if (settings.resizeMode === ResizeMode.WEB_OPTIMIZED) {
        // Smart Mode: Calculate per image based on orientation
        const isLandscape = img.width > img.height;
        targetWidth = isLandscape ? 1600 : 1200;
        targetHeight = isLandscape ? 1200 : 1600;
    }

    canvas.width = targetWidth;
    canvas.height = targetHeight;

    // Fill background
    ctx.fillStyle = settings.fillBackground;
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    if (settings.maintainAspectRatio && settings.resizeMode !== ResizeMode.ORIGINAL) {
      const scale = Math.min(targetWidth / img.width, targetHeight / img.height);
      const x = (targetWidth / 2) - (img.width / 2) * scale;
      const y = (targetHeight / 2) - (img.height / 2) * scale;
      ctx.drawImage(img, x, y, img.width * scale, img.height * scale);
    } else {
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    }

    // Determine Quality
    // If Optimize for Web is on, we use a sweet spot of 0.75 (similar to TinyPNG perception)
    // Otherwise use the slider value.
    const effectiveQuality = settings.optimizeForWeb ? 0.75 : settings.quality;

    return canvas.toDataURL(settings.format, effectiveQuality);
  };

  // Process Single Active Image
  const handleProcessActive = async () => {
    if (!activeItem) return;
    
    setItems(prev => prev.map(i => i.id === activeItem.id ? { ...i, isProcessing: true } : i));
    
    const processedUrl = await processSingleImage(activeItem);
    
    setItems(prev => prev.map(i => i.id === activeItem.id ? { 
        ...i, 
        processedUrl: processedUrl, 
        isProcessing: false 
    } : i));
  };

  // Process All Images
  const handleProcessAll = async () => {
    if (items.length === 0) return;
    setIsProcessingAll(true);

    // Process sequentially to avoid freezing UI too much
    for (const item of items) {
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, isProcessing: true } : i));
        const processedUrl = await processSingleImage(item);
        setItems(prev => prev.map(i => i.id === item.id ? { 
            ...i, 
            processedUrl: processedUrl, 
            isProcessing: false 
        } : i));
    }
    setIsProcessingAll(false);
  };

  // Smart Name Generation (Single)
  const handleSmartName = async () => {
    if (!activeItem?.processedUrl) return;
    setIsNaming(true);
    const name = await generateSmartFilename(activeItem.processedUrl, settings.format);
    
    setItems(prev => prev.map(i => i.id === activeId ? { ...i, generatedName: name } : i));
    setIsNaming(false);
  };

  // Smart Name Generation (All)
  const handleSmartNameAll = async () => {
    const processedItems = items.filter(i => i.processedUrl);
    if (processedItems.length === 0) {
        alert("Please convert images first before generating names.");
        return;
    }

    setIsNamingAll(true);

    // Process sequentially to respect API rate limits and avoid browser lag
    for (const item of processedItems) {
        const name = await generateSmartFilename(item.processedUrl!, settings.format);
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, generatedName: name } : i));
    }

    setIsNamingAll(false);
  };

  // Helper to get final filename
  const getFinalFilename = (item: ImageItem) => {
    let filename = item.generatedName;
    if (!filename) {
        const originalName = item.file.name.split('.')[0] || 'image';
        filename = `${originalName}_converted`;
    }
    if (settings.seoKeywords) {
        // Basic sanitization for keywords
        const suffix = settings.seoKeywords.trim().replace(/[^a-zA-Z0-9-_]/g, '-');
        if (suffix) filename += `-${suffix}`;
    }
    return filename;
  };

  // Download Single
  const handleDownload = (item: ImageItem) => {
    if (!item.processedUrl) return;
    const link = document.createElement('a');
    const ext = settings.format.split('/')[1];
    link.download = `${getFinalFilename(item)}.${ext}`;
    link.href = item.processedUrl;
    link.click();
  };

  // Download All (ZIP)
  const handleDownloadAll = async () => {
    const processedItems = items.filter(i => i.processedUrl);
    if (processedItems.length === 0) return;

    const zip = new JSZip();
    const ext = settings.format.split('/')[1];

    processedItems.forEach(item => {
        if (item.processedUrl) {
            const filename = `${getFinalFilename(item)}.${ext}`;
            // Remove data URL prefix
            const data = item.processedUrl.split(',')[1];
            zip.file(filename, data, { base64: true });
        }
    });

    const content = await zip.generateAsync({ type: "blob" });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(content);
    link.download = "converted_images.zip";
    link.click();
  };

  const removeItem = (id: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setItems(prev => {
          const next = prev.filter(i => i.id !== id);
          if (activeId === id) {
              setActiveId(next.length > 0 ? next[0].id : null);
          }
          return next;
      });
  };

  // Handlers for inputs
  const handleWidthChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newWidth = parseInt(e.target.value) || 0;
    setSettings(s => {
      if (s.maintainAspectRatio && activeItem) {
        const ratio = activeItem.originalHeight / activeItem.originalWidth;
        return { ...s, width: newWidth, height: Math.round(newWidth * ratio), resizeMode: ResizeMode.CUSTOM };
      }
      return { ...s, width: newWidth, resizeMode: ResizeMode.CUSTOM };
    });
  };

  const handleHeightChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newHeight = parseInt(e.target.value) || 0;
    setSettings(s => {
      if (s.maintainAspectRatio && activeItem) {
        const ratio = activeItem.originalWidth / activeItem.originalHeight;
        return { ...s, height: newHeight, width: Math.round(newHeight * ratio), resizeMode: ResizeMode.CUSTOM };
      }
      return { ...s, height: newHeight, resizeMode: ResizeMode.CUSTOM };
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-300">
      {/* Hidden Canvas for processing */}
      <canvas ref={canvasRef} className="hidden" />

      {/* Header */}
      <header className="bg-white dark:bg-slate-900 border-b border-gray-200 dark:border-slate-800 sticky top-0 z-20 transition-colors duration-300">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-brand-600 rounded-lg flex items-center justify-center text-white font-bold shadow-sm">
              P
            </div>
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">PixelShift <span className="text-brand-600 dark:text-brand-400 font-normal text-base">Converter</span></h1>
          </div>
          
          <div className="flex items-center gap-4">
            <button 
              onClick={toggleTheme}
              className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-gray-600 dark:text-slate-300 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 rounded-full transition-colors"
              aria-label="Toggle Dark Mode"
            >
              {darkMode ? (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
                  </svg>
                  <span>Light</span>
                </>
              ) : (
                <>
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
                  </svg>
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 p-4 sm:p-8 transition-colors duration-300">
        <div className="max-w-[1400px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* Left Panel: Preview & List */}
          <div 
            className="lg:col-span-8 flex flex-col gap-6 relative"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* Drag Overlay */}
            {isDraggingOver && (
                <div className="absolute inset-0 z-50 bg-brand-500/10 backdrop-blur-sm border-4 border-brand-500 border-dashed rounded-2xl flex items-center justify-center transition-all duration-300 pointer-events-none">
                    <div className="bg-white dark:bg-slate-900 p-8 rounded-xl shadow-xl flex flex-col items-center animate-bounce">
                        <svg className="w-16 h-16 text-brand-500 mb-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                        </svg>
                        <p className="text-xl font-bold text-brand-600 dark:text-brand-400">Drop to add images</p>
                    </div>
                </div>
            )}

            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-200 dark:border-slate-800 p-6 transition-colors duration-300 flex flex-col h-full">
              
              {/* Empty State / Dropzone */}
              {items.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-12">
                  <div className="w-full max-w-2xl">
                     <Dropzone onFilesSelected={handleFilesSelect} />
                  </div>
                </div>
              ) : (
                <div className="flex flex-col h-full gap-4">
                  <div className="flex justify-between items-center">
                    <h2 className="font-semibold text-gray-900 dark:text-white">
                       {activeItem ? activeItem.file.name : 'Select an image'}
                    </h2>
                    <button 
                      onClick={() => setItems([])}
                      className="text-sm text-red-600 hover:text-red-700 dark:text-red-500 dark:hover:text-red-400 font-medium"
                    >
                      Clear All
                    </button>
                  </div>
                  
                  {/* Main Preview Area */}
                  <div className="relative bg-slate-100 dark:bg-slate-950/50 rounded-xl overflow-hidden flex-1 min-h-[400px] flex items-center justify-center border border-gray-200 dark:border-slate-800 transition-colors duration-300">
                    {activeItem ? (
                        <img 
                        src={activeItem.processedUrl || activeItem.originalUrl} 
                        alt="Preview" 
                        className="max-w-full max-h-[600px] object-contain shadow-lg"
                        />
                    ) : (
                        <p className="text-gray-400">Select an image to preview</p>
                    )}
                  </div>

                  {/* Dimensions Info */}
                  {activeItem && (
                    <div className="flex gap-4 text-sm text-gray-500 dark:text-slate-400 justify-center">
                        <div className="flex flex-col items-center">
                           <span className="uppercase text-[10px] font-bold text-gray-400 dark:text-slate-500 tracking-wider">Original</span>
                           <span>{activeItem.originalWidth} × {activeItem.originalHeight}</span>
                        </div>
                        <div className="w-px bg-gray-300 dark:bg-slate-700"></div>
                        <div className="flex flex-col items-center">
                           <span className="uppercase text-[10px] font-bold text-gray-400 dark:text-slate-500 tracking-wider">Output</span>
                           <span>{settings.width} × {settings.height}</span>
                        </div>
                    </div>
                  )}

                  {/* Thumbnail Strip (Bulk List) */}
                  <div className="mt-2 border-t border-gray-200 dark:border-slate-800 pt-4">
                      <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin">
                          {items.map(item => (
                              <div 
                                key={item.id}
                                onClick={() => setActiveId(item.id)}
                                className={`
                                    relative flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden cursor-pointer border-2 transition-all
                                    ${activeId === item.id 
                                        ? 'border-brand-500 ring-2 ring-brand-200 dark:ring-brand-900' 
                                        : 'border-transparent hover:border-gray-300 dark:hover:border-slate-600'}
                                `}
                              >
                                  <img src={item.originalUrl} className="w-full h-full object-cover" alt="thumbnail" />
                                  {item.processedUrl && (
                                      <div className="absolute top-1 right-1 w-3 h-3 bg-green-500 rounded-full border border-white shadow-sm"></div>
                                  )}
                                  {item.isProcessing && (
                                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                                      </div>
                                  )}
                                  <button 
                                    onClick={(e) => removeItem(item.id, e)}
                                    className="absolute top-0 left-0 bg-black/50 text-white p-0.5 hover:bg-red-600 opacity-0 hover:opacity-100 group-hover:opacity-100 transition-opacity"
                                  >
                                      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                                  </button>
                              </div>
                          ))}
                          
                          {/* Add more button */}
                          <div 
                            onClick={() => addMoreInputRef.current?.click()}
                            className="flex-shrink-0 w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 dark:border-slate-700 flex items-center justify-center hover:bg-gray-50 dark:hover:bg-slate-800 transition-colors cursor-pointer relative"
                          >
                              <svg className="w-6 h-6 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                              </svg>
                              <input 
                                ref={addMoreInputRef}
                                type="file" 
                                multiple 
                                accept="image/*" 
                                className="hidden"
                                onChange={(e) => {
                                    if(e.target.files) handleFilesSelect(Array.from(e.target.files));
                                    e.target.value = '';
                                }}
                              />
                          </div>
                      </div>
                      <p className="text-xs text-gray-400 mt-2 text-center">{items.length} image{items.length !== 1 ? 's' : ''} loaded</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Controls */}
          <div className="lg:col-span-4 flex flex-col gap-6">
            <div className={`bg-white dark:bg-slate-900 rounded-2xl shadow-sm border border-gray-200 dark:border-slate-800 p-6 sticky top-24 transition-all duration-300 ${items.length === 0 ? 'opacity-50 pointer-events-none grayscale' : 'opacity-100'}`}>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-6">Configuration</h2>

              <div className="space-y-6">
                
                {/* Format Selection */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">Output Format</label>
                  <div className="grid grid-cols-3 gap-3">
                    {[ImageFormat.WEBP, ImageFormat.JPEG, ImageFormat.PNG].map((fmt) => (
                      <button
                        key={fmt}
                        onClick={() => setSettings(s => ({ ...s, format: fmt }))}
                        className={`px-3 py-2 text-sm font-medium rounded-lg border transition-colors ${
                          settings.format === fmt
                            ? 'bg-brand-50 dark:bg-brand-900/30 border-brand-500 text-brand-700 dark:text-brand-300 ring-1 ring-brand-500'
                            : 'bg-white dark:bg-slate-800 border-gray-300 dark:border-slate-600 text-gray-700 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {fmt.split('/')[1].toUpperCase()}
                      </button>
                    ))}
                  </div>
                  {/* Helper text if PNG + Optimize is selected */}
                  {settings.format === ImageFormat.PNG && settings.optimizeForWeb && (
                      <div className="mt-2 p-2 rounded bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200">
                          <p><strong>Tip:</strong> Browser optimization doesn't reduce PNG file size much. Switch to <strong>WEBP</strong> for up to 30% smaller files with transparency.</p>
                      </div>
                  )}
                </div>

                {/* Resize Presets */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-2">Resize Strategy</label>
                  <select
                    value={settings.resizeMode}
                    onChange={(e) => setSettings(s => ({ ...s, resizeMode: e.target.value as ResizeMode }))}
                    className="block w-full pl-3 pr-10 py-2 text-base border-gray-300 dark:border-slate-600 focus:outline-none focus:ring-brand-500 focus:border-brand-500 sm:text-sm rounded-md border bg-white dark:bg-slate-800 text-gray-900 dark:text-white transition-colors"
                  >
                    <option value={ResizeMode.WEB_OPTIMIZED}>Auto Web Optimized (Smart)</option>
                    <option value={ResizeMode.ORIGINAL}>Original Dimensions</option>
                    <option value={ResizeMode.LANDSCAPE_WEB}>Landscape (1600 x 1200)</option>
                    <option value={ResizeMode.PORTRAIT_WEB}>Portrait (1200 x 1600)</option>
                    <option value={ResizeMode.CUSTOM}>Custom Dimensions</option>
                  </select>
                  {settings.resizeMode === ResizeMode.WEB_OPTIMIZED && (
                      <p className="mt-1.5 text-xs text-brand-600 dark:text-brand-400">
                          Automatically detects orientation. Landscape: 1600×1200. Portrait: 1200×1600.
                      </p>
                  )}
                </div>

                {/* Dimensions Inputs */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-1">Width (px)</label>
                    <input
                      type="number"
                      value={settings.width}
                      onChange={handleWidthChange}
                      disabled={settings.resizeMode !== ResizeMode.CUSTOM}
                      className="block w-full shadow-sm focus:ring-brand-500 focus:border-brand-500 sm:text-sm border-gray-300 dark:border-slate-600 rounded-md p-2 border bg-white dark:bg-slate-800 text-gray-900 dark:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-gray-100 dark:disabled:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 dark:text-slate-400 uppercase tracking-wider mb-1">Height (px)</label>
                    <input
                      type="number"
                      value={settings.height}
                      onChange={handleHeightChange}
                      disabled={settings.resizeMode !== ResizeMode.CUSTOM}
                      className="block w-full shadow-sm focus:ring-brand-500 focus:border-brand-500 sm:text-sm border-gray-300 dark:border-slate-600 rounded-md p-2 border bg-white dark:bg-slate-800 text-gray-900 dark:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-gray-100 dark:disabled:bg-slate-900"
                    />
                  </div>
                </div>

                 {/* Aspect Ratio & Fill */}
                 <div className="flex items-center justify-between">
                    <label className={`flex items-center text-sm text-gray-700 dark:text-slate-300 cursor-pointer ${settings.resizeMode === ResizeMode.ORIGINAL ? 'opacity-50 cursor-not-allowed' : ''}`}>
                      <input
                        type="checkbox"
                        checked={settings.maintainAspectRatio}
                        disabled={settings.resizeMode === ResizeMode.ORIGINAL}
                        onChange={(e) => setSettings(s => ({ ...s, maintainAspectRatio: e.target.checked }))}
                        className="h-4 w-4 text-brand-600 focus:ring-brand-500 border-gray-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 disabled:cursor-not-allowed"
                      />
                      <span className="ml-2">Maintain Aspect Ratio</span>
                    </label>
                    
                    <div className="flex items-center gap-2">
                       <span className="text-xs text-gray-500 dark:text-slate-400">Fill Color:</span>
                       <input 
                          type="color" 
                          value={settings.fillBackground}
                          onChange={(e) => setSettings(s => ({...s, fillBackground: e.target.value}))}
                          className="h-6 w-6 p-0 border-0 rounded overflow-hidden cursor-pointer bg-transparent"
                       />
                    </div>
                </div>

                {/* Optimization Toggle */}
                <div className="bg-brand-50 dark:bg-brand-900/20 p-3 rounded-lg border border-brand-100 dark:border-brand-800/50">
                    <label className="flex items-start cursor-pointer">
                      <div className="flex items-center h-5">
                        <input
                          type="checkbox"
                          checked={settings.optimizeForWeb}
                          onChange={(e) => setSettings(s => ({ ...s, optimizeForWeb: e.target.checked }))}
                          className="h-4 w-4 text-brand-600 focus:ring-brand-500 border-gray-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800"
                        />
                      </div>
                      <div className="ml-3 text-sm">
                        <span className="font-medium text-brand-800 dark:text-brand-300">Optimize for Web</span>
                        <p className="text-gray-500 dark:text-slate-400 text-xs mt-0.5">
                            Smart compression (smaller file size, metadata stripped). Recommended for websites.
                        </p>
                      </div>
                    </label>
                </div>

                {/* Quality Slider */}
                {(settings.format === ImageFormat.JPEG || settings.format === ImageFormat.WEBP) && (
                  <div className={`transition-opacity duration-300 ${settings.optimizeForWeb ? 'opacity-50 pointer-events-none grayscale' : 'opacity-100'}`}>
                    <div className="flex justify-between mb-1">
                      <label className="block text-sm font-medium text-gray-700 dark:text-slate-300">Quality</label>
                      <span className="text-sm text-gray-500 dark:text-slate-400">
                          {settings.optimizeForWeb ? "Smart (Auto)" : `${Math.round(settings.quality * 100)}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.1"
                      max="1"
                      step="0.05"
                      value={settings.optimizeForWeb ? 0.75 : settings.quality}
                      onChange={(e) => setSettings(s => ({ ...s, quality: parseFloat(e.target.value) }))}
                      className="w-full h-2 bg-gray-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-brand-600"
                    />
                  </div>
                )}

                <hr className="border-gray-200 dark:border-slate-800" />

                {/* Action Buttons */}
                <div className="space-y-3">
                   <div className="grid grid-cols-2 gap-3">
                        <Button 
                            onClick={handleProcessActive} 
                            disabled={!activeItem || activeItem.isProcessing}
                            isLoading={activeItem?.isProcessing}
                            variant="secondary"
                            className="w-full text-sm"
                        >
                            Convert Current
                        </Button>
                        <Button 
                            onClick={handleProcessAll} 
                            disabled={items.length === 0 || isProcessingAll}
                            isLoading={isProcessingAll}
                            className="w-full text-sm"
                        >
                            Convert All ({items.length})
                        </Button>
                   </div>
                    
                    {/* Smart Name All Button */}
                   {items.some(i => i.processedUrl) && (
                       <div className="relative group w-full">
                           <Button
                                onClick={handleSmartNameAll}
                                disabled={isNamingAll}
                                isLoading={isNamingAll}
                                variant="ghost"
                                className="w-full text-xs border border-brand-200 dark:border-slate-700 disabled:opacity-50"
                                icon={
                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                                    </svg>
                                }
                           >
                               Smart Name All (AI)
                           </Button>
                       </div>
                   )}

                  {activeItem && activeItem.processedUrl && (
                    <div className="bg-brand-50 dark:bg-slate-800/50 p-4 rounded-xl border border-brand-100 dark:border-slate-700 mt-4 space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500">
                        <div className="flex flex-col gap-3">
                             <div className="flex items-center justify-between">
                                <label className="text-xs font-bold text-brand-800 dark:text-brand-300 uppercase">Rename Tool</label>
                             </div>
                             
                             <div className="space-y-2">
                                 {/* Manual / Smart Name Input */}
                                 <div className="flex gap-2 relative group">
                                     <input 
                                        type="text" 
                                        placeholder="Filename"
                                        value={activeItem.generatedName || ''} 
                                        onChange={(e) => setItems(prev => prev.map(i => i.id === activeId ? {...i, generatedName: e.target.value} : i))}
                                        className="flex-1 text-sm border-gray-300 dark:border-slate-600 rounded-md focus:ring-brand-500 focus:border-brand-500 border px-3 py-2 bg-white dark:bg-slate-800 text-gray-900 dark:text-white"
                                     />
                                     {/* Gemini Feature */}
                                     <div className="relative">
                                         <button
                                            onClick={handleSmartName}
                                            disabled={isNaming}
                                            title="Use AI to generate a smart filename"
                                            className="h-full p-2 bg-white dark:bg-slate-800 border border-brand-200 dark:border-slate-600 text-brand-600 dark:text-brand-400 rounded-md hover:bg-brand-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                         >
                                            {isNaming ? (
                                                <svg className="animate-spin h-5 w-5" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                            ) : (
                                                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                                                </svg>
                                            )}
                                         </button>
                                     </div>
                                 </div>
                                 
                                 {/* SEO Suffix */}
                                 <div className="relative">
                                     <input 
                                         type="text" 
                                         placeholder="Global SEO Suffix (e.g. summer-2024)"
                                         value={settings.seoKeywords}
                                         onChange={(e) => setSettings(s => ({ ...s, seoKeywords: e.target.value }))}
                                         className="block w-full shadow-sm focus:ring-brand-500 focus:border-brand-500 text-xs border-gray-300 dark:border-slate-600 rounded-md p-2 border bg-white dark:bg-slate-800 text-gray-900 dark:text-white transition-colors placeholder-gray-400"
                                     />
                                     <div className="absolute inset-y-0 right-0 pr-2 flex items-center pointer-events-none">
                                         <span className="text-[10px] text-gray-400 uppercase font-bold tracking-wider">Suffix</span>
                                     </div>
                                 </div>
                             </div>
                             
                             <p className="text-[10px] text-gray-500 dark:text-gray-400 truncate bg-black/5 dark:bg-white/5 p-2 rounded border border-black/5 dark:border-white/5">
                                <span className="font-semibold">Output:</span> {getFinalFilename(activeItem)}.{settings.format.split('/')[1]}
                             </p>
                        </div>
                        
                        <div className="grid grid-cols-1 gap-2 pt-2">
                             <Button 
                                onClick={() => handleDownload(activeItem)} 
                                variant="primary"
                                className="w-full"
                                icon={
                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                    </svg>
                                }
                            >
                                Download Current
                            </Button>
                        </div>
                    </div>
                  )}

                  {items.some(i => i.processedUrl) && (
                      <Button 
                          onClick={handleDownloadAll}
                          variant="secondary" 
                          className="w-full border-brand-300 dark:border-brand-800 text-brand-700 dark:text-brand-300 hover:bg-white dark:hover:bg-slate-700"
                      >
                          Download All (ZIP)
                      </Button>
                  )}

                </div>
              </div>
            </div>
          </div>

        </div>
      </main>
    </div>
  );
};

export default App;