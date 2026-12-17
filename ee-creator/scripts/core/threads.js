const Thread = require("./thread");

class Threads {
  constructor(config, adapter, saved = {}) {
    this.config = config;
    this.adapter = adapter;
    this.saved = saved;
    this.instances = new Map();
  }

  forModule(moduleId) {
    const key = this.config.mode === "monothread" ? "mono" : "module:" + moduleId;
    if (!this.instances.has(key)) {
      const saved = this.saved[key];
      const compatible = saved?.provider === this.config.provider && saved.model === this.config.model &&
        saved.reasoning_effort === this.config.reasoning_effort;
      this.instances.set(key, new Thread(this.config, this.adapter, compatible ? saved : undefined));
    }
    return [key, this.instances.get(key)];
  }
}

module.exports = Threads;
