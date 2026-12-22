# Agents and models

The main session orchestrates on its own model. A subagent runs on the cheapest model that does its job
well; Opus is the exception and needs a reason. An agent without a model inherits the main session's, so
leaving it out means Opus.

| Model | For |
| --- | --- |
| `haiku` | Running and distilling: test and lint runs, searches, read-only checks against a written list |
| `sonnet` | Writing and judging against a brief: tests, code to a spec, code and draft reviews, research |
| `opus` | Open judgment where a wrong answer costs more than the run: architecture, a plan, a root cause that cheaper runs missed |

- **Every agent definition** in `.claude/agents/` has a `model:` line, including one a session writes for
  itself (an art director, a domain checker). Name the reason in the definition when it is `opus`.
- **Every ad-hoc spawn** (`general-purpose`, `Explore`, `Plan`, an agent in a workflow script) names its
  model from the table; without one it runs on Opus.
- **A fork always runs on the main session's model.** Fork only when the task needs the whole conversation;
  otherwise spawn a fresh agent with a brief and a model.
- When a cheaper model's result falls short, rerun that one task on the next model up; don't raise the
  default.
