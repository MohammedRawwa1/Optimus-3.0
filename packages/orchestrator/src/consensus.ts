/**
 * Consensus Coordinator — Multi-agent agreement protocol
 *
 * Adapted from ruflo-main agent-consensus-coordinator and agent-byzantine-coordinator.
 * Enables multiple agents to agree on decisions through voting rounds.
 */

import { AgentId, Result, success, failure, EventBus, globalEventBus } from '@optimus/core';

// =============================================================================
// Types
// =============================================================================

export type ConsensusStrategy = 'majority' | 'unanimous' | 'weighted' | 'median';
export type VoteValue = 'agree' | 'disagree' | 'abstain';

export interface Vote {
  agentId: AgentId;
  value: VoteValue;
  weight: number;
  rationale: string;
  timestamp: string;
}

export interface ConsensusRound {
  id: string;
  topic: string;
  context: Record<string, unknown>;
  strategy: ConsensusStrategy;
  participants: AgentId[];
  votes: Vote[];
  result: ConsensusResult | null;
  startedAt: string;
  completedAt: string | null;
}

export interface ConsensusResult {
  decision: boolean;
  confidence: number;
  voteSummary: { agree: number; disagree: number; abstain: number; total: number };
  turnout: number;
  strategy: ConsensusStrategy;
}

export interface ConsensusConfig {
  minParticipants: number;
  timeoutMs: number;
  defaultWeight: number;
  requireRationale: boolean;
}

// =============================================================================
// Consensus Coordinator
// =============================================================================

export class ConsensusCoordinator {
  private rounds: Map<string, ConsensusRound> = new Map();
  private roundCounter = 0;
  private config: ConsensusConfig;

  constructor(config?: Partial<ConsensusConfig>) {
    this.config = {
      minParticipants: 2,
      timeoutMs: 60000,
      defaultWeight: 1,
      requireRationale: true,
      ...config,
    };
  }

  /**
   * Initiate a new consensus round
   */
  async propose(topic: string, participants: AgentId[], options?: {
    context?: Record<string, unknown>;
    strategy?: ConsensusStrategy;
  }): Promise<Result<ConsensusRound>> {
    if (participants.length < this.config.minParticipants) {
      return failure(new Error(`Need at least ${this.config.minParticipants} participants, got ${participants.length}`));
    }

    const id = `consensus-${++this.roundCounter}-${Date.now().toString(36)}`;
    const round: ConsensusRound = {
      id,
      topic,
      context: options?.context || {},
      strategy: options?.strategy || 'majority',
      participants,
      votes: [],
      result: null,
      startedAt: new Date().toISOString(),
      completedAt: null,
    };

    this.rounds.set(id, round);

    globalEventBus.emit(
      EventBus.createEvent('system:info', 'consensus-coordinator', {
        roundId: id,
        topic,
        participants: participants.length,
        strategy: round.strategy,
      })
    );

    return success(round);
  }

  /**
   * Cast a vote in an active consensus round
   */
  async vote(roundId: string, agentId: AgentId, value: VoteValue, options?: {
    rationale?: string;
    weight?: number;
  }): Promise<Result<Vote>> {
    const round = this.rounds.get(roundId);
    if (!round) return failure(new Error(`Consensus round not found: ${roundId}`));
    if (round.result) return failure(new Error(`Consensus round ${roundId} already completed`));
    if (!round.participants.includes(agentId)) return failure(new Error(`Agent ${agentId} not a participant`));
    if (round.votes.some((v) => v.agentId === agentId)) return failure(new Error(`Agent ${agentId} already voted`));

    if (this.config.requireRationale && value !== 'abstain' && !options?.rationale) {
      return failure(new Error('Rationale required for non-abstain votes'));
    }

    const vote: Vote = {
      agentId,
      value,
      weight: options?.weight || this.config.defaultWeight,
      rationale: options?.rationale || '',
      timestamp: new Date().toISOString(),
    };

    round.votes.push(vote);
    await this.checkCompletion(round);

    return success(vote);
  }

  /**
   * Get the current state of a consensus round
   */
  getRound(roundId: string): ConsensusRound | undefined {
    return this.rounds.get(roundId);
  }

  /**
   * List all rounds
   */
  listRounds(): ConsensusRound[] {
    return Array.from(this.rounds.values());
  }

  /**
   * Get active (unresolved) rounds
   */
  getActiveRounds(): ConsensusRound[] {
    return Array.from(this.rounds.values()).filter((r) => r.result === null);
  }

  /**
   * Force complete a round (e.g., on timeout)
   */
  async forceComplete(roundId: string): Promise<Result<ConsensusResult>> {
    const round = this.rounds.get(roundId);
    if (!round) return failure(new Error(`Round not found: ${roundId}`));
    if (round.result) return failure(new Error(`Round ${roundId} already completed`));

    return success(this.computeResult(round));
  }

  /**
   * Check if all participants voted and compute result
   */
  private async checkCompletion(round: ConsensusRound): Promise<void> {
    // Check if all participants have voted or timeout
    const allVoted = round.participants.every((p) => round.votes.some((v) => v.agentId === p));
    const now = Date.now();
    const started = new Date(round.startedAt).getTime();
    const timedOut = (now - started) > this.config.timeoutMs;

    if (allVoted || timedOut) {
      round.result = this.computeResult(round);
      round.completedAt = new Date().toISOString();

      globalEventBus.emit(
        EventBus.createEvent('system:info', 'consensus-coordinator', {
          roundId: round.id,
          topic: round.topic,
          decision: round.result.decision,
          confidence: round.result.confidence,
          turnout: round.result.turnout,
          timedOut,
        })
      );
    }
  }

  /**
   * Compute the consensus result based on the strategy
   */
  private computeResult(round: ConsensusRound): ConsensusResult {
    const voted = round.participants.filter((p) => round.votes.some((v) => v.agentId === p));
    const turnout = voted.length / round.participants.length;

    const weights = { agree: 0, disagree: 0, abstain: 0 };
    const counts = { agree: 0, disagree: 0, abstain: 0 };

    for (const vote of round.votes) {
      weights[vote.value] += vote.weight;
      counts[vote.value]++;
    }

    const totalWeight = weights.agree + weights.disagree + weights.abstain;

    let decision: boolean;
    let confidence: number;

    switch (round.strategy) {
      case 'unanimous':
        decision = counts.disagree === 0 && counts.agree > 0;
        confidence = decision ? 1.0 : 0.0;
        break;

      case 'weighted':
        decision = weights.agree > weights.disagree;
        confidence = totalWeight > 0 ? weights.agree / (weights.agree + weights.disagree) : 0;
        break;

      case 'median':
        // Use the median agent's vote
        const sortedVotes = round.votes.sort((a, b) => a.weight - b.weight);
        const median = sortedVotes[Math.floor(sortedVotes.length / 2)];
        decision = median.value === 'agree';
        confidence = median.value !== 'abstain' ? 0.6 : 0.0;
        break;

      case 'majority':
      default:
        decision = counts.agree > counts.disagree;
        const totalVoted = counts.agree + counts.disagree;
        confidence = totalVoted > 0 ? counts.agree / totalVoted : 0;
        break;
    }

    return {
      decision,
      confidence,
      voteSummary: { ...counts, total: round.votes.length },
      turnout,
      strategy: round.strategy,
    };
  }
}

// =============================================================================
// Factory
// =============================================================================

export function createConsensusCoordinator(config?: Partial<ConsensusConfig>): ConsensusCoordinator {
  return new ConsensusCoordinator(config);
}
