import { ChatOpenAI } from "@langchain/openai";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { AIConnection } from "./types.ts";

/**
 * The AI service decides the model and ignores the name in a request. A name
 * of OpenAI here would make LangChain use its Responses API.
 */
const MODEL_OF_THE_SERVICE = "ai-service";

/** The chat model of the agent: the AI service, which answers in the shape of the OpenAI API. */
export function createChatModel(connection: AIConnection): BaseChatModel {
  return new ChatOpenAI({
    model: MODEL_OF_THE_SERVICE,
    apiKey: connection.token,
    configuration: {
      baseURL: connection.baseUrl,
      defaultHeaders: connection.headers,
      fetch: connection.fetch,
    },
    // `think` is the field of the service for thinking models.
    modelKwargs: connection.thinking ? { think: true } : {},
    // One request of the owner is one question. A second try is the owner's.
    maxRetries: 0,
  });
}
