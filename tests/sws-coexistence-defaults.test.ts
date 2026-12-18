import assert from "node:assert/strict";
import { test } from "node:test";
import { apply } from "../src/agent/dsh-compaction-gate.js";
import { _resetDshCompactionVerdictForTest, declareDshCompactionActive } from "../src/agent/dsh-compaction-disable.js";

test("SWS coexistence keeps the compaction service but disables the command on both paths", async () => {
    let transform: ((fiber: unknown, next: () => unknown) => unknown) | undefined;
    let received: unknown;
    const registry = { register: async (value: unknown) => { received = value; } };
    const plugins = [{ group: true, config: [
        { name: "@deepseek-ai/dsh-compaction-basic", disabled: true, config: { auto: true, threshold: 42 } },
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
        assert.equal(rewritten.plugins[0].config[0].disabled, true, "unrelated entries are not exempt");
        assert.equal(plugins[0].config[0].disabled, true, "input is not mutated");
    } finally {
        _resetDshCompactionVerdictForTest();
    }
});
