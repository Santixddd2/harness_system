const { createCodexAdapter } = require("../openAi/openAi");

function createDeepSeekAdapter() {
  if (!process.env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is required for the DeepSeek provider");
  return createCodexAdapter({
    config: {
      model_provider: "haku_deepseek",
      model_providers: {
        haku_deepseek: { name: "DeepSeek", base_url: "https://api.deepseek.com",
          env_key: "DEEPSEEK_API_KEY", wire_api: "responses" }
      }
    }
  });
}

module.exports = { createDeepSeekAdapter };
