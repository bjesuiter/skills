# Toolchain complexity

Map each hook, wrapper and config to callers, inputs, outputs and unique guarantees. Include editor integrations, CI, publishing and platform-specific setup. Check resolved configuration for one representative file per package type.

When several tools can cover the same callers, use `jb-stack-prefs` to break ties between viable options. Require evidence of redundant work or maintenance cost before recommending removal. If preferences are unavailable, disclose the gap and rely on repository evidence.

For each overlap, identify what would disappear if one layer were removed. Preserve differences such as staged-file filtering, environment setup or exit handling. Recommend consolidation only when the surviving path covers every caller. Validate through the original entry points.

For JS tool consolidation, see [complexity probes](voidzero.md#complexity).
