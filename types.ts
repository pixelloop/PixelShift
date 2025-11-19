export enum ImageFormat {
  JPEG = 'image/jpeg',
  PNG = 'image/png',
  WEBP = 'image/webp',
}

export enum ResizeMode {
  ORIGINAL = 'ORIGINAL',
  WEB_OPTIMIZED = 'WEB_OPTIMIZED', // Smart Landscape/Portrait switch
  LANDSCAPE_WEB = 'LANDSCAPE_WEB', // 1600x1200
  PORTRAIT_WEB = 'PORTRAIT_WEB',   // 1200x1600
  CUSTOM = 'CUSTOM',
}

export interface ConversionSettings {
  format: ImageFormat;
  quality: number;
  resizeMode: ResizeMode;
  width: number;
  height: number;
  maintainAspectRatio: boolean;
  fillBackground: string; // Hex color for padding if aspect ratio differs
  seoKeywords: string;
  optimizeForWeb: boolean;
}

export interface ImageItem {
  id: string;
  file: File;
  originalUrl: string;
  originalWidth: number;
  originalHeight: number;
  processedUrl: string | null;
  isProcessing: boolean;
  generatedName: string | null;
}