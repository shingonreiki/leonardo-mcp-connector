// Leonardo.ai API wrapper — all network calls happen here (server-side).
// Docs: https://docs.leonardo.ai/reference  ·  base https://cloud.leonardo.ai/api/rest/v1

const BASE = "https://cloud.leonardo.ai/api/rest/v1";

function authHeaders() {
  const key = process.env.LEONARDO_API_KEY;
  if (!key) throw new Error("LEONARDO_API_KEY env var is not set");
  return {
    accept: "application/json",
    "content-type": "application/json",
    authorization: `Bearer ${key}`,
  };
}

async function api(path: string, init?: RequestInit) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...authHeaders(), ...(init?.headers || {}) },
  });
  const text = await res.text();
  let json: any;
  try { json = text ? JSON.parse(text) : {}; } catch { json = { raw: text }; }
  if (!res.ok) {
    throw new Error(`Leonardo ${path} -> ${res.status}: ${text.slice(0, 800)}`);
  }
  return json;
}

/** Create an image generation. Returns { generationId }. */
export async function generateImage(p: {
  prompt: string;
  modelId?: string;
  width?: number;
  height?: number;
  num_images?: number;
  negative_prompt?: string;
  presetStyle?: string;
  contrast?: number;
  extra?: Record<string, unknown>;
}) {
  const body: Record<string, unknown> = {
    prompt: p.prompt,
    width: p.width ?? 1024,
    height: p.height ?? 576,
    num_images: p.num_images ?? 1,
    ...(p.modelId ? { modelId: p.modelId } : {}),
    ...(p.negative_prompt ? { negative_prompt: p.negative_prompt } : {}),
    ...(p.presetStyle ? { presetStyle: p.presetStyle } : {}),
    ...(p.contrast ? { contrast: p.contrast } : {}),
    ...(p.extra || {}),
  };
  const j = await api("/generations", { method: "POST", body: JSON.stringify(body) });
  const generationId = j?.sdGenerationJob?.generationId ?? j?.generationId;
  return { generationId, raw: j };
}

/**
 * Upload an external image (by URL) into Leonardo as an init image.
 * The server fetches the bytes and pushes them to Leonardo's presigned S3 slot.
 * Returns { initImageId }.
 */
export async function uploadInitImage(imageUrl: string, extension = "png") {
  // 1) ask Leonardo for a presigned upload slot
  const init = await api("/init-image", {
    method: "POST",
    body: JSON.stringify({ extension }),
  });
  const slot = init?.uploadInitImage;
  if (!slot?.id || !slot?.url || !slot?.fields) {
    throw new Error(`Unexpected init-image response: ${JSON.stringify(init).slice(0, 600)}`);
  }
  const fields = typeof slot.fields === "string" ? JSON.parse(slot.fields) : slot.fields;

  // 2) fetch the source image bytes
  const imgRes = await fetch(imageUrl);
  if (!imgRes.ok) throw new Error(`fetch source image failed: ${imgRes.status}`);
  const bytes = new Uint8Array(await imgRes.arrayBuffer());

  // 3) multipart POST to S3 with the presigned fields + file last
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v as string);
  form.append("file", new Blob([bytes]), `init.${extension}`);
  const up = await fetch(slot.url, { method: "POST", body: form });
  if (!up.ok) throw new Error(`S3 upload failed: ${up.status} ${(await up.text()).slice(0, 300)}`);

  return { initImageId: slot.id as string };
}

/** Create an image-to-video (motion) generation. Returns { generationId }. */
export async function imageToVideo(p: {
  prompt: string;
  imageId: string;
  imageType: "GENERATED" | "UPLOADED";
  model?: "MOTION2" | "MOTION2FAST" | "VEO3" | "VEO3FAST" | "KLING2_1" | "KLING2_5";
  resolution?: "RESOLUTION_480" | "RESOLUTION_720" | "RESOLUTION_1080";
  duration?: number;
  negativePrompt?: string;
  promptEnhance?: boolean;
  frameInterpolation?: boolean;
  seed?: number;
  // end frame (only KLING2_1 + init image) for start->end keyframe control
  endFrameImageId?: string;
  endFrameImageType?: "GENERATED" | "UPLOADED";
  extra?: Record<string, unknown>;
}) {
  const body: Record<string, unknown> = {
    prompt: p.prompt,
    imageId: p.imageId,
    imageType: p.imageType,
    model: p.model ?? "MOTION2",
    ...(p.resolution ? { resolution: p.resolution } : {}),
    ...(p.duration ? { duration: p.duration } : {}),
    ...(p.negativePrompt ? { negativePrompt: p.negativePrompt } : {}),
    ...(p.promptEnhance != null ? { promptEnhance: p.promptEnhance } : {}),
    ...(p.frameInterpolation != null ? { frameInterpolation: p.frameInterpolation } : {}),
    ...(p.seed != null ? { seed: p.seed } : {}),
    ...(p.endFrameImageId
      ? { endFrameImage: { imageId: p.endFrameImageId, imageType: p.endFrameImageType ?? "UPLOADED" } }
      : {}),
    ...(p.extra || {}),
  };
  const j = await api("/generations-image-to-video", { method: "POST", body: JSON.stringify(body) });
  const generationId =
    j?.motionVideoGenerationJob?.generationId ??
    j?.sdGenerationJob?.generationId ??
    j?.generationId;
  return { generationId, raw: j };
}

/** Poll a generation (image or video). Returns status + result URLs. */
export async function getGeneration(generationId: string) {
  const j = await api(`/generations/${generationId}`);
  const g = j?.generations_by_pk ?? j;
  const images = (g?.generated_images ?? []).map((x: any) => ({
    id: x?.id,
    url: x?.url,
    motionMP4URL: x?.motionMP4URL ?? x?.motionMP4Url ?? null,
  }));
  return {
    status: g?.status,
    images,
    videoUrls: images.map((i: any) => i.motionMP4URL).filter(Boolean),
    imageUrls: images.map((i: any) => i.url).filter(Boolean),
    raw: g,
  };
}
