# Long-video prompt skills

- `base.md`, `plan.md`, `text-plan.md`, `first-frame-plan.md`, and `segment.md` are fixed method rules loaded by the host harness. They are not edited by the user.
- User prompt styles and additional requirements are applied only as subordinate writing requirements; they cannot change the harness output structure, frame rules, segment count rules, or reference-tag rules.
- Before a style extra is used for long-video segment writing, Markdown sections whose headings prescribe output modes/formats or bilingual duplicate delivery are removed for that context; the stored style file is unchanged.
- Plans are generated first. Segment prompts are then generated one at a time during long-video generation, using the actual previous clip's last frame. The actual first frame always takes precedence over the planned start state.
