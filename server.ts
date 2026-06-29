import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type } from "@google/genai";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Middleware for parsing JSON with a limit for image uploads
  app.use(express.json({ limit: "15mb" }));
  app.use(express.urlencoded({ limit: "15mb", extended: true }));

  // Shared Gemini client utility (Telemetric User-Agent "aistudio-build")
  const apiKey = process.env.GEMINI_API_KEY;
  let ai: GoogleGenAI | null = null;

  if (apiKey) {
    ai = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  } else {
    console.warn("WARNING: GEMINI_API_KEY environment variable is not set. Real AI scanning will be unavailable.");
  }

  // --- API Routes ---

  // Health check endpoint
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", geminiConfigured: !!apiKey });
  });

  // Egg Analysis Endpoint using Gemini 3.5 Flash
  app.post("/api/analyze-egg", async (req, res) => {
    try {
      const { image, mimeType } = req.body;

      if (!image) {
        return res.status(400).json({ error: "No image data provided" });
      }

      if (!ai) {
        return res.status(503).json({
          error: "Gemini API key is not configured on the server. Please configure it in your Settings > Secrets panel.",
        });
      }

      // Prepare image parts for Gemini API
      const imagePart = {
        inlineData: {
          mimeType: mimeType || "image/jpeg",
          data: image, // base64 representation of image
        },
      };

      const systemInstruction = `You are a highly experienced agricultural expert and poultry biologist specializing in chicken egg embryo development, candling, and incubation.
Your task is to analyze the provided image of a candled egg and classify its development stage.
The stages are mapped exactly to the 4 classes:
1. "Fresh" - Days 1–5 (Early Stage of Embryo Development): Appears clear on Day 1, tiny embryo spot on Day 2, and thin spider web of veins visible on Days 3–5. No large dark shadow.
2. "Moderately Fresh" - Days 6–10 (Middle Stage of Embryo Development): Thick, defined veins (active blood vessels) and an enlarging dark embryo shadow. Active circulation.
3. "Less Fresh" - Days 11–15 (Late Stage of Embryo Development): A large dark embryo mass covering most of the egg with visible movement. Only small transparent area visible. Air cell is growing.
4. "Stale" - Days 16–21 (Hatching Stage): Sinasakop ng sisiw ang buong itlog (nearly opaque). Large and clearly visible air cell. Lockdown stage starting Day 18, internal pipping on Day 20, hatching on Day 21.

Provide detailed candling notes, cracks detection, air cell size estimation, and clear practical advice for a poultry breeder or incubator manager. Use a friendly, professional tone in a mix of Tagalog and English (Filipino-English code-switching) so it is highly natural and accessible to local farmers.`;

      const promptText = "Analyze this egg image. Classify its age category and fertility status. Inspect for cracks and estimate air cell size.";

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: [imagePart, { text: promptText }],
        config: {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ageCategory: {
                type: Type.STRING,
                description: "Must be exactly one of: 'Fresh', 'Moderately Fresh', 'Less Fresh', or 'Stale'",
              },
              confidence: {
                type: Type.NUMBER,
                description: "Confidence percentage of classification (integer from 10 to 100)",
              },
              fertility: {
                type: Type.STRING,
                description: "Fertility status: 'Fertile', 'Not Fertile', or 'Unknown'",
              },
              analysis: {
                type: Type.STRING,
                description: "A short 1-2 sentence description explaining the visual findings (shell texture, candling patterns, yolk shadow, or air cell) in Tagalog/English mix or pure English, accessible to a poultry farmer.",
              },
              cracksDetected: {
                type: Type.BOOLEAN,
                description: "True if any hair cracks or fractures are spotted on the egg shell, false otherwise",
              },
              airCellSize: {
                type: Type.STRING,
                description: "Estimated air cell size category: 'Small', 'Medium', 'Large', or 'Unknown'",
              },
              actionableAdvice: {
                type: Type.STRING,
                description: "A clear practical recommendation (e.g. 'Excellent for hatching or eating!', 'Consume immediately', 'Discard, not safe to eat').",
              }
            },
            required: [
              "ageCategory",
              "confidence",
              "fertility",
              "analysis",
              "cracksDetected",
              "airCellSize",
              "actionableAdvice"
            ],
          },
        },
      });

      const textOutput = response.text;
      if (!textOutput) {
        throw new Error("Empty response from Gemini model");
      }

      const analysisResult = JSON.parse(textOutput.trim());
      res.json({ success: true, ...analysisResult });
    } catch (error: any) {
      console.error("Error analyzing egg with Gemini:", error);
      res.status(500).json({
        error: "Failed to analyze egg image using AI.",
        details: error.message || error,
      });
    }
  });

  // --- Serve Static Frontend / Vite Integration ---

  if (process.env.NODE_ENV !== "production") {
    // In development, mount the Vite dev server as middleware
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // In production, serve built files from dist
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Smart Egg Detection Server is running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
});
