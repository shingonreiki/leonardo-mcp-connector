import { createMcpHandler } from "mcp-handler";
import { z } from "zod";
import {
  generateImage,
  uploadInitImage,
  imageToVideo,
  getGeneration,
} from "@/lib/leonardo";

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});
const fail = (e: unknown) => ({
  isError: true,
  content: [{ type: "text" as const, text: `ERROR: ${e instanceof Error ? e.message : String(e)}` }],
});

const handler = createMcpHandler(
  (server) => {
    server.tool(
      "leonardo_generate_image",
      "Generate image(s) on Leonardo.ai. Returns a generationId — poll it with leonardo_get_generation. width/height multiples of 8 (<=1536).",
      {
        prompt: z.string(),
        modelId: z.string().optional().describe("Leonardo model ID (omit for default)"),
        width: z.number().int().optional().default(1024),
        height: z.number().int().optional().default(576),
        num_images: z.number().int().min(1).max(8).optional().default(1),
        negative_prompt: z.string().optional(),
        presetStyle: z.string().optional(),
        contrast: z.number().optional(),
      },
      async (args) => {
        try { return ok(await generateImage(args)); } catch (e) { return fail(e); }
      }
    );

    server.tool(
      "leonardo_upload_init_image",
      "Upload an external image (by https URL, e.g. a Higgsfield/cloudfront still) into Leonardo as an init image. Returns initImageId for use as imageId with imageType 'UPLOADED' in leonardo_image_to_video.",
      {
        imageUrl: z.string().url(),
        extension: z.enum(["png", "jpg", "jpeg", "webp"]).optional().default("png"),
      },
      async ({ imageUrl, extension }) => {
        try { return ok(await uploadInitImage(imageUrl, extension)); } catch (e) { return fail(e); }
      }
    );

    server.tool(
      "leonardo_image_to_video",
      "Create an image-to-video (motion) generation from a Leonardo image. imageType 'GENERATED' for a Leonardo generated image, 'UPLOADED' for an init image from leonardo_upload_init_image. Models: MOTION2, MOTION2FAST, VEO3, VEO3FAST, KLING2_1, KLING2_5. For precise start->end motion use endFrameImageId (KLING2_1 + UPLOADED init images). Returns generationId — poll with leonardo_get_generation.",
      {
        prompt: z.string(),
        imageId: z.string(),
        imageType: z.enum(["GENERATED", "UPLOADED"]),
        model: z.enum(["MOTION2", "MOTION2FAST", "VEO3", "VEO3FAST", "KLING2_1", "KLING2_5"]).optional(),
        resolution: z.enum(["RESOLUTION_480", "RESOLUTION_720", "RESOLUTION_1080"]).optional(),
        duration: z.number().int().optional(),
        negativePrompt: z.string().optional(),
        promptEnhance: z.boolean().optional(),
        frameInterpolation: z.boolean().optional(),
        seed: z.number().int().optional(),
        endFrameImageId: z.string().optional(),
        endFrameImageType: z.enum(["GENERATED", "UPLOADED"]).optional(),
      },
      async (args) => {
        try { return ok(await imageToVideo(args)); } catch (e) { return fail(e); }
      }
    );

    server.tool(
      "leonardo_get_generation",
      "Poll a Leonardo generation (image or video) by id. Returns status (PENDING/COMPLETE/FAILED), imageUrls and videoUrls.",
      { generationId: z.string() },
      async ({ generationId }) => {
        try { return ok(await getGeneration(generationId)); } catch (e) { return fail(e); }
      }
    );
  },
  {},
  { basePath: "/api" }
);

// --- simple shared-secret auth: Authorization: Bearer <CONNECTOR_SECRET> OR ?secret=... ---
function authorized(req: Request): boolean {
  const secret = process.env.CONNECTOR_SECRET;
  if (!secret) return true; // if no secret configured, allow (not recommended)
  const auth = req.headers.get("authorization") || "";
  if (auth === `Bearer ${secret}`) return true;
  const url = new URL(req.url);
  if (url.searchParams.get("secret") === secret) return true;
  return false;
}

async function guarded(req: Request) {
  if (!authorized(req)) return new Response("Unauthorized", { status: 401 });
  return handler(req);
}

export { guarded as GET, guarded as POST, guarded as DELETE };
