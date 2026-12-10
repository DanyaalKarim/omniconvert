/**
 * Tool options in the browser (SRS FR-CORE-14): which options are shown, what is wrong with
 * the current values, and what is sent to the API. The API checks everything again.
 */
import type { TextOption, Tool, ToolOption } from './types';
import type { TaskOptions } from './api';

/** Confirmation fields live next to the password, under this suffix; never sent. */
export const CONFIRM_SUFFIX = '__confirm';

/** Passwords are confirmed when they lock a file (typing mistakes would lock the user out). */
export const needsConfirmation = (tool: Tool, option: ToolOption) =>
  option.type === 'secret' && option.required;

export function initialValues(tool: Tool): Record<string, string> {
  return Object.fromEntries(
    tool.options.map((option) => [option.key, option.type === 'choice' ? option.default : ''])
  );
}

/** A text option is shown only while the option it depends on has the matching value. */
export function isShown(option: ToolOption, values: Record<string, string>): boolean {
  if (option.type !== 'text' || !option.requiredWhen) return true;
  return values[option.requiredWhen.option] === option.requiredWhen.value;
}

function textRequired(option: TextOption, values: Record<string, string>): boolean {
  return option.required || (option.requiredWhen !== null && isShown(option, values));
}

/**
 * The problem with each option, keyed by option key, in plain words (FR-CORE-16).
 * An empty field that is required has a problem but is not "invalid" yet: `touched` says
 * whether to show it under the field.
 */
export function optionProblems(tool: Tool, values: Record<string, string>): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const option of tool.options) {
    if (!isShown(option, values)) continue;
    const value = values[option.key] ?? '';
    if (option.type === 'text') {
      const trimmed = value.trim();
      if (!trimmed) {
        if (textRequired(option, values))
          problems[option.key] = `Enter ${option.label.toLowerCase()}.`;
      } else if (trimmed.length > option.maxLength || !new RegExp(option.pattern).test(trimmed)) {
        problems[option.key] = option.hint ?? `Check the ${option.label.toLowerCase()}.`;
      }
    } else if (option.type === 'secret') {
      if (!value) {
        if (option.required) problems[option.key] = `Enter a ${option.label.toLowerCase()}.`;
      } else if (value.length < option.minLength || value.length > option.maxLength) {
        problems[option.key] =
          option.minLength > 1
            ? `Use ${option.minLength} to ${option.maxLength} characters.`
            : `Use at most ${option.maxLength} characters.`;
      } else if (needsConfirmation(tool, option) && values[option.key + CONFIRM_SUFFIX] !== value) {
        problems[option.key + CONFIRM_SUFFIX] = 'The two passwords don’t match.';
      }
    }
  }
  return problems;
}

/** What is sent: choices as they are, shown text trimmed, passwords only when given. */
export function optionsToSend(tool: Tool, values: Record<string, string>): TaskOptions {
  const options: TaskOptions = {};
  for (const option of tool.options) {
    const value = values[option.key] ?? '';
    if (option.type === 'choice') options[option.key] = value || option.default;
    else if (option.type === 'text') {
      if (isShown(option, values) && value.trim()) options[option.key] = value.trim();
    } else if (value) options[option.key] = value;
  }
  return options;
}
