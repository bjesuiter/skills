# Test Coverage Gaps

Find important behavior that could break without any test failing. Rank by risk; a coverage percentage can point to unexecuted code but does not show whether behavior is protected.

List the scoped owner's observable behaviors from its entry points, contracts, and bug history. Include failure paths: rejected input, denied permission, failed dependency, partial completion, retry, and cancellation. Match each behavior to the test that would fail if it broke. Search every test layer before calling one unprotected.

For each gap, record:

- the unprotected behavior and its file/line reference;
- the credible regression and who it would hurt;
- the nearest existing tests and why they would miss it; and
- the proposed test, its owner boundary, and its expected result from a source independent of the implementation.

Propose at most five gaps per scope, highest risk first, and state how many others you left out. Each proposed test must pass the [Value Gate](value-gate.md). Prefer extending an existing test at the same boundary over adding a new one.

Report gaps with the action **add**, and write the tests only after JB authorizes them. Prove each added test by breaking the protected behavior temporarily: the test must fail for the intended reason, then pass once the behavior is restored.

Rate a gap **high** when the regression would lose data, money, access, or security, **medium** when it would break a main workflow visibly, and **low** otherwise.

Completion means every listed behavior is matched to a protecting test or recorded as a gap, including those left out of the proposals.
