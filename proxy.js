/**
 * Anything Pro API Proxy - All-in-One Version
 * 包含：模型列表 (GET) & 聊天代理 (POST)
 */

export async function handleRequest(request) {
  const url = new URL(request.url);
  const method = request.method;

  // 1. 公共 CORS 配置
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };

  // 2. 处理 OPTIONS 预检请求
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // 3. 路由分发逻辑
  try {
    // 路由 A: 获取模型列表
    if (method === "GET" && url.pathname.endsWith("/models")) {
      const models = [
        { id: "gpt-5", object: "model", created: 1712534400, owned_by: "anything-pro" },
        { id: "gpt-5-turbo", object: "model", created: 1712534400, owned_by: "anything-pro" },
        { id: "claude-4.6-sonnet", object: "model", created: 1712534400, owned_by: "anything-pro" },
        { id: "claude-4.6-opus", object: "model", created: 1712534400, owned_by: "anything-pro" },
        { id: "gemini-2.5-pro", object: "model", created: 1712534400, owned_by: "anything-pro" },
      ];
      return Response.json({ object: "list", data: models }, { headers: corsHeaders });
    }

    // 路由 B: 聊天补全
    if (method === "POST" && url.pathname.endsWith("/chat/completions")) {
      console.log("[API PROXY] POST request received");

      const authHeader = request.headers.get("Authorization");
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return Response.json({ error: { message: "Invalid or missing Bearer token", code: "invalid_auth" } }, { status: 401, headers: corsHeaders });
      }

      const body = await request.json();
      const { model, messages, temperature, stream = false } = body;

      // 模型映射逻辑
      let targetIntegration = "/integrations/chat-gpt/conversationgpt4";
      if (model === "gpt-5" || model === "gpt-5-turbo") {
        targetIntegration = "/integrations/chat-gpt/conversationgpt4";
      } else if (model === "claude-4.6-sonnet") {
        targetIntegration = "/integrations/anthropic-claude-sonnet-4-5";
      } else if (model === "claude-4.6-opus") {
        targetIntegration = "/integrations/anthropic-claude-opus-4-6";
      } else if (model === "gemini-2.5-pro") {
        targetIntegration = "/integrations/google-gemini-2-5-pro";
      }

      // 请求上游接口
      const response = await fetch(targetIntegration, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages, temperature, stream: false }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        return Response.json({ error: { message: `Upstream error: ${errorText}`, code: response.status } }, { status: response.status, headers: corsHeaders });
      }

      const data = await response.json();
      const content = data.choices[0].message.content;

      // 非流式响应
      if (!stream) {
        return Response.json({
          id: `chatcmpl-${Date.now()}`,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ message: { role: "assistant", content }, finish_reason: "stop", index: 0 }],
        }, { headers: corsHeaders });
      }

      // 模拟流式响应逻辑 (SSE)
      const encoder = new TextEncoder();
      const streamId = `chatcmpl-${Date.now()}`;
      const timestamp = Math.floor(Date.now() / 1000);

      const readable = new ReadableStream({
        async start(controller) {
          const words = content.split(/(\s+)/);
          
          // 发送角色 Chunk
          const initialChunk = { id: streamId, object: "chat.completion.chunk", created: timestamp, model, choices: [{ delta: { role: "assistant", content: "" }, index: 0, finish_reason: null }] };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(initialChunk)}\n\n`));

          // 发送内容 Chunks
          for (const word of words) {
            if (word === "") continue;
            const chunk = { id: streamId, object: "chat.completion.chunk", created: timestamp, model, choices: [{ delta: { content: word }, index: 0, finish_reason: null }] };
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`));
          }

          // 发送结束标识
          const finalChunk = { id: streamId, object: "chat.completion.chunk", created: timestamp, model, choices: [{ delta: {}, index: 0, finish_reason: "stop" }] };
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(finalChunk)}\n\n`));
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        },
      });

      return new Response(readable, {
        headers: { ...corsHeaders, "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" },
      });
    }

    // 默认错误响应
    return new Response("Not Found", { status: 404, headers: corsHeaders });

  } catch (error) {
    console.error("[API PROXY] Error:", error);
    return Response.json({ error: { message: error.message, code: 500 } }, { status: 500, headers: corsHeaders });
  }
}

// Anything 等平台要求的默认导出（适配 Next.js 或 Serverless 架构）
export async function POST(req) { return handleRequest(req); }
export async function GET(req) { return handleRequest(req); }
export async function OPTIONS(req) { return handleRequest(req); }
