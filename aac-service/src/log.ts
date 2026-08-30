type LogFn = (obj: Record<string, unknown>, msg: string) => void;

function emit(level: "debug" | "info" | "error", obj: Record<string, unknown>, msg: string): void {
  const line = JSON.stringify({ level, service: "aac-service", msg, ...obj });
  console.error(line);
}

export const logger: { debug: LogFn; info: LogFn; error: LogFn } = {
  debug: (obj, msg) => {
    if (process.env.LOG_LEVEL === "debug") emit("debug", obj, msg);
  },
  info: (obj, msg) => emit("info", obj, msg),
  error: (obj, msg) => emit("error", obj, msg),
};
