import { afterEach, describe, expect, it, vi } from "vitest";
import type { Server } from "socket.io";

import { broadcastChange, setSocketServer } from "@/lib/realtime/notify";

describe("broadcastChange", () => {
    afterEach(() => {
        vi.useRealTimers();
        setSocketServer(undefined as unknown as Server);
    });

    it("sends a burst of changes as one now and one at the end, per topic", () => {
        vi.useFakeTimers();
        const sent: string[] = [];
        setSocketServer({ to: (room: string) => ({ emit: (_: string, { topic }: { topic: string }) => sent.push(`${room} ${topic}`) }) } as unknown as Server);

        // a bulk move's automations: thousands of "leads changed" in a moment
        for (let i = 0; i < 5000; i++) broadcastChange(1, "leads");
        broadcastChange(1, "tasks");
        broadcastChange(2, "leads");
        expect(sent).toEqual(["org:1 leads", "org:1 tasks", "org:2 leads"]);

        // the gap ends: one more for the topic that kept changing, nothing for the others
        vi.advanceTimersByTime(1000);
        expect(sent).toEqual(["org:1 leads", "org:1 tasks", "org:2 leads", "org:1 leads"]);

        // and that last one started a gap of its own, which ends quietly
        vi.advanceTimersByTime(1000);
        expect(sent).toHaveLength(4);
    });
});
