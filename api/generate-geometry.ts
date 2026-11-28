import { handleGenerateGeometry, type ApiRequestLike, type ApiResponseLike } from "../server/apiApp.js";

export const maxDuration = 60;

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  await handleGenerateGeometry(req, res);
}
