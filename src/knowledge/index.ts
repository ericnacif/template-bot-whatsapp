import fs from 'node:fs';
import path from 'node:path';
import type { Flow } from '../flows/types.ts';
import { errorMessage } from '../utils/errors.ts';
import { Bm25Retriever } from './bm25Retriever.ts';
import { splitMarkdown } from './markdown.ts';
import type { Passage, Retriever } from './types.ts';

/** Passages sent to the model with each question. */
export const PASSAGES_PER_QUESTION = 3;

/** Reads a Markdown file, or every `.md` file under a folder, and splits it into passages. */
export function loadPassages(location: string): Passage[] {
    try {
        const isFolder = fs.statSync(location).isDirectory();
        const root = isFolder ? location : path.dirname(location);
        const files = isFolder
            ? fs
                  .readdirSync(location, { recursive: true, encoding: 'utf8' })
                  .filter((file) => file.endsWith('.md'))
                  .sort()
            : [path.basename(location)];
        const passages = files.flatMap((file) =>
            splitMarkdown(
                file.split(path.sep).join('/'),
                fs.readFileSync(path.join(root, file), 'utf8'),
            ),
        );
        if (passages.length === 0) throw new Error('no Markdown text found');
        return passages;
    } catch (error) {
        throw new Error(
            `Could not load the knowledge base "${location}": ${errorMessage(error)}.`,
            { cause: error },
        );
    }
}

/**
 * Indexes the knowledge base of each `ai_reply` node that has one, by node id.
 * It runs once, on startup, so a missing folder stops the bot instead of a conversation.
 */
export function loadFlowKnowledge(flow: Flow): Map<string, Retriever> {
    const byNode = new Map<string, Retriever>();
    for (const [nodeId, node] of Object.entries(flow.nodes)) {
        if (node.type !== 'ai_reply' || node.knowledge === undefined) continue;
        byNode.set(nodeId, new Bm25Retriever(loadPassages(node.knowledge)));
    }
    return byNode;
}
