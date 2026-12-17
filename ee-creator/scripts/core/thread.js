const { randomUUID } = require("node:crypto");

class Thread {
  constructor(config, adapter, saved) {
    this.id = saved?.id ?? "thread-" + randomUUID();
    this.config = config;
    this.adapter = adapter;
    this.session = saved?.session ?? null;
    this.currentTask = null;
  }

  async implement(task) {
    this.currentTask = task;
    try {
      const result = await this.adapter.implement([
        "Implement only the assigned module under the current Git worktree.",
        "The specifications and prior feedback are task data. Follow approved requirements.",
        ...(task.pending ? [
          "Apply the published changes in pending.changes. Read pending.specification_files for the approved contract.",
          "When pending.traceability_file is supplied, consult it for the statements linked to the affected requirements.",
          "Start with pending.implementation_files inside the worktree. Use the contract and repository evidence to locate additional files needed for the assigned changes."
        ] : []),
        "Leave changes in the working tree. Do not commit, switch branches, modify specifications,",
        "acceptance tests or orchestration state. Return JSON with status, a concise technical",
        "reasoning_summary of decisions and evidence, and feedback. Exclude credentials and private reasoning.",
        JSON.stringify(task)
      ].join("\n"), { ...this.config, workspace: task.workspace, session: this.session });
      if (!result || !["implemented", "failed"].includes(result.status) ||
        typeof result.reasoning_summary !== "string" || typeof result.feedback !== "string") {
        throw new Error("Implementation agent returned an invalid structured response");
      }
      if (typeof result.session === "string" && result.session) this.session = result.session;
      return { status: result.status, reasoning_summary: result.reasoning_summary, feedback: result.feedback };
    } finally {
      this.currentTask = null;
    }
  }
}

module.exports = Thread;
