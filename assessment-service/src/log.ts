type LogFields = Record<string, unknown>;

export const logger = {
  info(fields: LogFields, msg: string): void {
    console.log(JSON.stringify({ level: "info", msg, ...fields }));
  },
  error(fields: LogFields, msg: string): void {
    console.error(JSON.stringify({ level: "error", msg, ...fields }));
  },
};
