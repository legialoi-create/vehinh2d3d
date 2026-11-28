import { handleGenerateGeometry, type ApiRequestLike, type ApiResponseLike } from "../server/apiApp.js";

export default async function handler(req: ApiRequestLike, res: ApiResponseLike): Promise<void> {
  await handleGenerateGeometry(req, res);
}
