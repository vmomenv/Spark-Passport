import { Router } from "express";

export const healthRouter: Router = Router();

healthRouter.get("/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "spark-pass-api",
    timestamp: new Date().toISOString(),
  });
});
