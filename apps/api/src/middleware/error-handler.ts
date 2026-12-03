import type { ErrorRequestHandler, RequestHandler } from "express";

export const notFoundHandler: RequestHandler = (request, response) => {
  response.status(404).json({
    error: "not_found",
    message: "The requested resource does not exist.",
    path: request.path,
  });
};

/**
 * Central error handler. It never echoes stack traces or request bodies, so
 * credentials and tokens cannot leak into responses or logs.
 */
export const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  console.error(
    JSON.stringify({
      level: "error",
      message: "Unhandled request error",
      error: error instanceof Error ? error.name : "UnknownError",
      ...(process.env.NODE_ENV === "production" || !(error instanceof Error)
        ? {}
        : { detail: error.message }),
    }),
  );

  if (response.headersSent) {
    return;
  }

  response.status(500).json({
    error: "internal_error",
    message: "An unexpected error occurred.",
  });
};
