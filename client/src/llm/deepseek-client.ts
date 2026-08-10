import { config } from "../config/config.js";

interface DeepSeekMessage {
  role: "system" | "user";
  content: string;
}

interface DeepSeekResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

export type DeepSeekFetch = typeof fetch;

export class DeepSeekClient {
  constructor(
    private readonly fetchImpl: DeepSeekFetch = globalThis.fetch,
    private readonly apiKey = config.ai.deepseek.apiKey,
    private readonly baseUrl = config.ai.deepseek.baseUrl,
    private readonly model = config.ai.deepseek.model,
  ) {}

  async completeJson<T>(system: string, userPayload: unknown): Promise<T> {
    if (!this.apiKey.trim()) {
      throw new Error(
        "未配置 DEEPSEEK_API_KEY。请先复制 client/.env.example 为 client/.env 并填写 API Key。",
      );
    }

    const messages: DeepSeekMessage[] = [
      { role: "system", content: system },
      { role: "user", content: `请严格输出 JSON。输入：\n${JSON.stringify(userPayload)}` },
    ];
    const body = JSON.stringify({
      model: this.model,
      messages,
      response_format: { type: "json_object" },
      temperature: 0,
      max_tokens: config.ai.deepseek.maxTokens,
      stream: false,
    });
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body,
        signal: AbortSignal.timeout(config.ai.deepseek.timeout),
      });
    } catch (error) {
      throw new Error(`DeepSeek 请求失败: ${(error as Error).message}`);
    }
    const httpMs = Date.now() - startedAt;
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`DeepSeek 返回 HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ""}`);
    }
    const payload = await response.json() as DeepSeekResponse;
    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error("DeepSeek 返回了空内容");
    let parsed: T;
    try {
      parsed = JSON.parse(content) as T;
    } catch {
      throw new Error("DeepSeek 返回内容不是有效 JSON");
    }
    console.log(
      `[deepseek] ${this.model} ${httpMs}ms | input=${payload.usage?.prompt_tokens ?? "?"} ` +
      `output=${payload.usage?.completion_tokens ?? "?"} tokens`,
    );
    const promptTokens = payload.usage?.prompt_tokens ?? 0;
    const completionTokens = payload.usage?.completion_tokens ?? 0;
    const totalTokens = payload.usage?.total_tokens ?? promptTokens + completionTokens;
    console.log(`[deepseek-usage] ${JSON.stringify({
      model: this.model,
      promptTokens,
      completionTokens,
      totalTokens,
      httpMs,
    })}`);
    return parsed;
  }
}
