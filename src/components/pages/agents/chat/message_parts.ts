import type { AgentUIMessage, AgentUITools } from '~/agents/ui_message';

export type AgentPart = AgentUIMessage['parts'][number];

export type AgentToolPart<N extends keyof AgentUITools> = Extract<AgentPart, { type: `tool-${N}` }>;

export type ProposalPart = AgentToolPart<'propose_puzzle'>;

/** A failed `propose_puzzle` call stays a quiet row in the step trace (the model retries it). */
export function isFailedProposalPart(part: AgentPart): part is ProposalPart {
  return (
    part.type === 'tool-propose_puzzle' &&
    (part.state === 'output-error' || (part.state === 'output-available' && !part.output.ok))
  );
}

/** An in-flight or passing `propose_puzzle` call shown as a proposal card or grid tile. */
export function isActiveProposalPart(part: AgentPart): part is ProposalPart {
  return (
    part.type === 'tool-propose_puzzle' &&
    (part.state === 'input-streaming' ||
      part.state === 'input-available' ||
      (part.state === 'output-available' && part.output.ok))
  );
}

/** Parts shown as rows of the step trace (thinking, tool calls, and failed draft retries). */
export type StepPart =
  | Extract<AgentPart, { type: 'reasoning' }>
  | AgentToolPart<'sql_query'>
  | AgentToolPart<'web_search'>
  | ProposalPart;

export type PartGroup =
  | { kind: 'steps'; key: string; parts: StepPart[] }
  | { kind: 'text'; key: string; text: string }
  | { kind: 'proposal'; key: string; part: ProposalPart }
  | { kind: 'proposal_grid'; key: string; parts: ProposalPart[] };

const isStep = (part: AgentPart): part is StepPart =>
  part.type === 'reasoning' ||
  part.type === 'tool-sql_query' ||
  part.type === 'tool-web_search' ||
  isFailedProposalPart(part);

/**
 * Group an assistant message's parts for rendering:
 * - 0 or 1 active puzzle proposals (unless `forceGrid` is set): chronological order (single inline card).
 * - 2+ active puzzle proposals (or locked via `forceGrid`): merged into one compact `proposal_grid`
 *   so intermediate reasoning/retry steps between sequential puzzle calls don't split or flicker the grid.
 */
export function groupParts(parts: AgentPart[], options?: { forceGrid?: boolean }): PartGroup[] {
  const activeIndices: number[] = [];
  const activeProposals: ProposalPart[] = [];
  parts.forEach((part, index) => {
    if (isActiveProposalPart(part)) {
      activeIndices.push(index);
      activeProposals.push(part);
    }
  });

  const useGrid =
    activeIndices.length >= 2 || (options?.forceGrid === true && activeIndices.length >= 1);
  if (!useGrid) {
    const groups: PartGroup[] = [];
    parts.forEach((part, index) => {
      if (isActiveProposalPart(part)) {
        groups.push({ kind: 'proposal', key: part.toolCallId, part });
      } else if (isStep(part)) {
        const last = groups.at(-1);
        if (last?.kind === 'steps') last.parts.push(part);
        else groups.push({ kind: 'steps', key: `steps-${index}`, parts: [part] });
      } else if (part.type === 'text' && part.text.trim()) {
        groups.push({ kind: 'text', key: `text-${index}`, text: part.text });
      }
    });
    return groups;
  }

  const firstProposalIndex = activeIndices[0]!;
  const lastProposalIndex = activeIndices.at(-1)!;

  const introTexts: { index: number; text: string }[] = [];
  const beforeSteps: StepPart[] = [];
  const afterGroups: PartGroup[] = [];

  parts.forEach((part, index) => {
    if (isActiveProposalPart(part)) return;
    if (index < lastProposalIndex) {
      if (isStep(part)) {
        beforeSteps.push(part);
      } else if (part.type === 'text' && part.text.trim()) {
        if (index < firstProposalIndex) introTexts.push({ index, text: part.text });
        else afterGroups.push({ kind: 'text', key: `text-${index}`, text: part.text });
      }
      return;
    }
    if (isStep(part)) {
      const last = afterGroups.at(-1);
      if (last?.kind === 'steps') last.parts.push(part);
      else afterGroups.push({ kind: 'steps', key: `steps-${index}`, parts: [part] });
    } else if (part.type === 'text' && part.text.trim()) {
      afterGroups.push({ kind: 'text', key: `text-${index}`, text: part.text });
    }
  });

  const groups: PartGroup[] = [];
  for (const item of introTexts) {
    groups.push({ kind: 'text', key: `text-${item.index}`, text: item.text });
  }
  if (beforeSteps.length > 0) {
    groups.push({ kind: 'steps', key: 'steps-before-grid', parts: beforeSteps });
  }
  groups.push({
    kind: 'proposal_grid',
    key: `grid-${activeProposals[0]!.toolCallId}`,
    parts: activeProposals
  });
  groups.push(...afterGroups);
  return groups;
}

export function messageText(message: AgentUIMessage) {
  return message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
}
