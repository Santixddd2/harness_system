const responseSchema = {
  type: "object",
  properties: {
    status: { type: "string", enum: ["implemented", "failed"] },
    reasoning_summary: { type: "string" },
    feedback: { type: "string" }
  },
  required: ["status", "reasoning_summary", "feedback"],
  additionalProperties: false
};

function createCodexAdapter(options = {}) {
  return {
    async implement(prompt, { workspace, model, reasoning_effort, session, timeout_ms, permissions }) {
      const { Codex } = await import("@openai/codex-sdk");
      const client = new Codex({
        ...options,
        config: {
          sandbox_workspace_write: { exclude_slash_tmp: true, exclude_tmpdir_env_var: true },
          shell_environment_policy: { inherit: "core", exclude: ["*KEY*", "*TOKEN*", "*SECRET*", "*PASSWORD*"] },
          ...options.config
        }
      });
      const threadOptions = { workingDirectory: workspace, model, modelReasoningEffort: reasoning_effort,
        sandboxMode: permissions.sandbox_mode, networkAccessEnabled: false, webSearchEnabled: false, approvalPolicy: "never" };
      const thread = session ? client.resumeThread(session, threadOptions) : client.startThread(threadOptions);
      const result = await thread.run(prompt, { outputSchema: responseSchema, signal: AbortSignal.timeout(timeout_ms) });
      return { ...JSON.parse(result.finalResponse), session: thread.id };
    }
  };
}

module.exports = { createCodexAdapter };
