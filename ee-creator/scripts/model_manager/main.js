const { createCodexAdapter } = require("./openAi/openAi");
const { createDeepSeekAdapter } = require("./deepseek/deepseek");

function modelManager(config) {
  if (!config.model) throw new Error("Set general_configurations.threads.model or HAKU_MODEL");
  if (config.provider === "deepseek") return createDeepSeekAdapter();
  if (config.provider === "openai") return createCodexAdapter(process.env.OPENAI_API_KEY
    ? { apiKey: process.env.OPENAI_API_KEY } : {});
  throw new Error("Unsupported implementation provider: " + config.provider);
}

module.exports = modelManager;
