import { handleHealthCheck, type ApiRequestLike, type ApiResponseLike } from "../server/apiApp.js";

export default function handler(req: ApiRequestLike, res: ApiResponseLike): void {
  handleHealthCheck(req, res);
}
