import assert from "node:assert/strict";
import { test } from "node:test";
import { apply } from "../src/agent/dsh-compaction-gate.js";
import { _resetDshCompactionVerdictForTest, declareDshCompactionActive } from "../src/agent/dsh-compaction-disable.js";

test("SWS coexistence keeps the compaction service but disables the command on both paths", async () => {
    let transform: ((fiber: unknown, next: () => unknown) => unknown) | undefined;
    let received: unknown;
    const registry = { register: async (value: unknown) => { received = value; } };
    const plugins = [{ group: true, config: [
        { name: "@deepseek-ai/dsh-compaction-basic", config: { auto: true, threshold: 42 } },
        { name: "@deepseek-ai/dsh-command-compact", config: { keep: true } },
    ] }];
    declareDshCompactionActive();
    try {
        apply({ on: (_event, listener) => { transform = listener; }, agentPresets: registry });
        assert.ok(transform);
        for (const id of ["sws", "sws-ptc", "standard", "ptc", "minimal", "cordis"]) {
            const input = { id, plugins };
            const coexist = id === "sws" || id === "sws-ptc";
            const expected = { ...input, plugins: [{ group: true, config: [
                coexist
                    ? { name: "@deepseek-ai/dsh-compaction-basic", config: { auto: false, threshold: 42 } }
                    : { name: "@deepseek-ai/dsh-compaction-basic", disabled: true, config: { auto: true, threshold: 42 } },
                { name: "@deepseek-ai/dsh-command-compact", disabled: true, config: { keep: true } },
            ] }] };
            assert.deepEqual(transform({ entry: { options: { name: "@deepseek-ai/dsh-agent-preset" } } }, () => input), expected, `${id} config`);
            await registry.register(input);
            assert.deepEqual(received, expected, `${id} register`);
        }
        const unrelated = { id: "sws", plugins };
        const rewritten = transform({ entry: { options: { name: "other" } } }, () => unrelated) as typeof unrelated;
        assert.equal((rewritten.plugins[0].config[0] as { disabled?: boolean }).disabled, true, "unrelated entries are not exempt");
        assert.equal(plugins[0].config[0].config.auto, true, "input is not mutated");
    } finally {
        _resetDshCompactionVerdictForTest();
    }
});

test("SWS coexistence preserves explicit disable and rejects dynamic configs on both paths", async () => {
    let transform: ((fiber: unknown, next: () => unknown) => unknown) | undefined;
    let received: unknown;
    const registry = { register: async (value: unknown) => { received = value; } };
    const rows = [
        { name: "@deepseek-ai/dsh-compaction-basic", disabled: true, config: { auto: true } },
        { name: "@deepseek-ai/dsh-compaction-basic", config: { __jsExpr: "({auto:true})" } },
        { name: "@deepseek-ai/dsh-compaction-basic", config: { auto: { __jsExpr: "true" } } },
        { name: "@deepseek-ai/dsh-compaction-basic", config: new Date() },
        { name: "@deepseek-ai/dsh-compaction-basic", config: null },
        { name: "@deepseek-ai/dsh-compaction-basic" },
        { name: "@deepseek-ai/dsh-compaction-basic", disabled: false, config: { threshold: 42 } },
    ];
    const expected = [rows[0], ...rows.slice(1, 5).map((row) => ({ ...row, disabled: true })),
        { ...rows[5], config: { auto: false } }, { ...rows[6], config: { threshold: 42, auto: false } }];
    declareDshCompactionActive();
    try {
        apply({ on: (_event, listener) => { transform = listener; }, agentPresets: registry });
        assert.ok(transform);
        for (const id of ["sws", "sws-ptc"]) {
            const input = { id, plugins: [{ group: true, config: rows }] };
            const output = { id, plugins: [{ group: true, config: expected }] };
            assert.deepEqual(transform({ entry: { options: { name: "@deepseek-ai/dsh-agent-preset" } } }, () => input), output);
            await registry.register(input);
            assert.deepEqual(received, output);
        }
    } finally {
        _resetDshCompactionVerdictForTest();
    }
});
