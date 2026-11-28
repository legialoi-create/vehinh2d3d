import { handleGetGeminiModels, type ApiRequestLike, type ApiResponseLike } from "../../server/apiApp.js";

export const maxDuration = 30;

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  await handleGetGeminiModels(req, res);
}
