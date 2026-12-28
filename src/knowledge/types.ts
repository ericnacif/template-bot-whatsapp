/** A piece of the knowledge base, small enough to send to the model with a question. */
export interface Passage {
    /** Where it came from: file and headings, such as `quartos.md > Quartos > Casal`. */
    source: string;
    text: string;
}

/**
 * Retrieval port: finds the passages that may answer a question.
 *
 * The flow engine does not know how the search works; replacing BM25 with embeddings means
 * writing another adapter, which is why the method is asynchronous.
 */
export interface Retriever {
    /** The best passages, most relevant first; empty when nothing matches. */
    search(question: string, limit: number): Promise<Passage[]>;
}
