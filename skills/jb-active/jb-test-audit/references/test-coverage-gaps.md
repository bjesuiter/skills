# Test Coverage Gaps

Find important behavior that could break without any test failing. Rank by risk; a coverage percentage shows unexecuted code, not unprotected behavior.

List the owner's observable behaviors from its entry points, contracts, and bug history, including failure paths: rejected input, denied permission, failed dependency, partial completion, retry, and cancellation. Match each to the test that would fail if it broke, searching every test layer.

For each gap, record:

- the unprotected behavior and its file/line reference;
- the credible regression and who it would hurt;
- the nearest existing tests and why they miss it; and
- the proposed test, its boundary, and an expected result independent of the implementation.

Propose at most five gaps per scope, highest risk first, and state how many you left out. Each proposed test must pass the [Value Gate](value-gate.md). Prefer extending an existing test at the same boundary.

Write tests only after JB authorizes them. Prove each one by temporarily breaking the protected behavior: it must fail for the intended reason, then pass once restored.

Severity: **high** when the regression would lose data, money, access, or security, **medium** when it would visibly break a main workflow, **low** otherwise.

Completion means every listed behavior is matched to a protecting test or recorded as a gap.
