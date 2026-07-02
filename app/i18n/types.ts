export type Locale = "en" | "zh-CN";

export type MessageValue = string | MessageTree;

export interface MessageTree {
  [key: string]: MessageValue;
}

export type Translator = (
  key: string,
  vars?: Record<string, string | number>,
) => string;
