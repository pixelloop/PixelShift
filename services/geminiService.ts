import { GoogleGenAI } from "@google/genai";

export const getApiKey = (): string | null => {
  // The API key must be obtained exclusively from the environment variable process.env.API_KEY
  // as per the coding guidelines.
  return process.env.API_KEY || null;
};

const getAI = () => {
  const key = getApiKey();
  if (!key) {
    console.warn("API Key missing. AI features will not work.");
    return null;
  }
  return new GoogleGenAI({ apiKey: key });
};

export const generateSmartFilename = async (base64Image: string, mimeType: string): Promise<string> => {
  const ai = getAI();
  if (!ai) return "processed-image";

  try {
    // Remove header if present (e.g. "data:image/png;base64,")
    const cleanBase64 = base64Image.split(',')[1] || base64Image;

    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: {
        parts: [
          {
            inlineData: {
              data: cleanBase64,
              mimeType: mimeType,
            },
          },
          {
            text: 'Generate a short, descriptive, seo-friendly filename for this image using lowercase letters and hyphens only. Do not include the file extension. Max 5 words. Example: "golden-retriever-sunset-park"',
          },
        ],
      },
    });

    const text = response.text;
    return text ? text.trim().replace(/[^a-z0-9-]/g, '') : "processed-image";
  } catch (error) {
    console.error("Error generating smart filename:", error);
    return "processed-image";
  }
};