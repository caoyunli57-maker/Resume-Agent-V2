export type OutputWriter = (message: string) => void;

/**
 * Routes the next stdin line exclusively to the workflow step that is
 * currently waiting for user confirmation. This prevents the outer command
 * loop from consuming desktop button commands such as an empty line or "y".
 */
export class InteractiveInput {
  private pending: {
    resolve: (line: string) => void;
    accepted: Set<string> | null;
  } | null = null;

  constructor(private readonly write: OutputWriter) {}

  wait(message: string, accepted?: readonly string[]): Promise<string> {
    if (this.pending) {
      return Promise.reject(new Error("已有等待中的用户输入"));
    }
    this.write(message);
    return new Promise<string>((resolve) => {
      this.pending = {
        resolve,
        accepted: accepted ? new Set(accepted.map((value) => value.toLowerCase())) : null,
      };
    });
  }

  consume(line: string): boolean {
    if (!this.pending) return false;
    const normalized = line.trim().toLowerCase();
    if (this.pending.accepted && !this.pending.accepted.has(normalized)) return false;
    const { resolve } = this.pending;
    this.pending = null;
    resolve(line);
    return true;
  }
}
