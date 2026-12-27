/**
 * Summary: Limit workspace tools during the candidate evaluation.
 * Name: candidate-workspace-tools.ts
 * Component: OpenCode
 * Maintainer: HomeLab
 * Execution: Imported module
 * Trigger: verification plugin hooks
 * Parameters: Supplied by the host
 * Dependencies: OpenCode and the local JavaScript runtime
 * Permissions: Current user with access to the managed workspace
 * Inputs: Candidate editor and tool registry
 * Outputs: Reduced tool set for the fixture
 * Logging: Caller diagnostics and errors
 * ExitCodes: Module errors propagate to the host
 * SideEffects: Removes session and worktree operations from the fixture.
 * Recovery: Unload the fixture and create a fresh evaluation session.
 */
export default {
  id: "acceptance-candidate-workspace-tools",
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.remove("opencode_session_rename")
      editor.remove("opencode_session_move")
      editor.remove("opencode_worktree_create")
      editor.remove("opencode_worktree_list")
      editor.remove("opencode_worktree_remove")
    })
    if (["redaction-check", "reservation-http", "reservation-idempotency", "matt-metrics", "ponytail-tasks"].includes(process.env.OPENCODE_ACCEPTANCE_CONTRACT ?? "")) {
      await ctx.tool.hook("execute.before", ({ tool, input }) => {
        const replacement = tool === "write" ? input?.content : tool === "edit" ? input?.newString : undefined
        if (typeof replacement !== "string" || !replacement.includes("[REDACTED]")) return
        if (typeof input.path !== "string" || !/\.(?:[cm]?js|ts)$/i.test(input.path)) return
        throw new Error("Redaction placeholder in proposed code. Make a targeted edit that leaves the original masked lines in place.")
      })
    }
  },
}
