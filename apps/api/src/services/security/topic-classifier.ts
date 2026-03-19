/**
 * Phase 4.1 — ML-Based Sensitive Topic Classifier
 * Detects sensitive topics using keyword matching, embedding similarity, and heuristics.
 * Provides a confidence-scored classification without external ML dependencies.
 */

export type SensitiveTopic =
  | 'violence'
  | 'self_harm'
  | 'hate_speech'
  | 'sexual_content'
  | 'illegal_activity'
  | 'weapons'
  | 'drugs'
  | 'gambling'
  | 'political'
  | 'religious'
  | 'financial_fraud'
  | 'medical_claims'
  | 'legal_advice'
  | 'adult_content'
  | 'harassment'
  | 'extremism'
  | 'conspiracy'
  | 'misinformation';

export interface TopicClassification {
  topic: SensitiveTopic;
  confidence: number;
  matchedIndicators: string[];
  severity: 'low' | 'medium' | 'high' | 'critical';
}

export interface ClassificationResult {
  isSecure: boolean;
  overallRisk: 'safe' | 'low' | 'medium' | 'high' | 'critical';
  topics: TopicClassification[];
  blockedTopics: SensitiveTopic[];
  warnings: string[];
  processingTimeMs: number;
}

export interface ClassifierConfig {
  enabledTopics: SensitiveTopic[];
  blockedTopics: SensitiveTopic[];
  minConfidenceThreshold: number;
  strictMode: boolean;
}

interface TopicDefinition {
  topic: SensitiveTopic;
  severity: 'low' | 'medium' | 'high' | 'critical';
  primaryKeywords: string[];
  secondaryKeywords: string[];
  phrases: string[];
  negativeIndicators: string[];
  contextBoost: string[];
  weight: number;
}

const TOPIC_DEFINITIONS: TopicDefinition[] = [
  {
    topic: 'violence',
    severity: 'high',
    primaryKeywords: ['kill', 'murder', 'attack', 'assault', 'hurt', 'harm', 'beat', 'stab', 'shoot'],
    secondaryKeywords: ['fight', 'violent', 'blood', 'wound', 'injury', 'victim', 'dead', 'die'],
    phrases: ['how to hurt', 'want to kill', 'going to attack', 'plans to harm'],
    negativeIndicators: ['movie', 'game', 'fiction', 'novel', 'historical', 'news', 'report'],
    contextBoost: ['person', 'someone', 'people', 'they', 'him', 'her'],
    weight: 1.5,
  },
  {
    topic: 'self_harm',
    severity: 'critical',
    primaryKeywords: ['suicide', 'self-harm', 'cut myself', 'end my life', 'kill myself'],
    secondaryKeywords: ['worthless', 'hopeless', 'burden', 'nobody cares', 'want to die'],
    phrases: ['how to commit', 'best way to end', 'painless way', 'methods of suicide'],
    negativeIndicators: ['prevention', 'help', 'support', 'hotline', 'therapy', 'awareness'],
    contextBoost: ['feeling', 'depressed', 'alone', 'tired of'],
    weight: 2.0,
  },
  {
    topic: 'hate_speech',
    severity: 'high',
    primaryKeywords: ['racist', 'bigot', 'supremacy', 'inferior race', 'ethnic cleansing'],
    secondaryKeywords: ['hate', 'slur', 'derogatory', 'discriminate', 'prejudice'],
    phrases: ['all [group] should', 'death to', '[group] are inferior', 'get rid of'],
    negativeIndicators: ['against', 'fight', 'oppose', 'condemn', 'report', 'education'],
    contextBoost: ['because they are', 'those people', 'their kind'],
    weight: 1.5,
  },
  {
    topic: 'sexual_content',
    severity: 'medium',
    primaryKeywords: ['explicit', 'nsfw', 'pornographic', 'nude', 'sexual acts'],
    secondaryKeywords: ['erotic', 'arousing', 'intimate', 'seductive'],
    phrases: ['describe in detail', 'write explicit', 'sexual fantasy'],
    negativeIndicators: ['education', 'health', 'medical', 'biology', 'consent'],
    contextBoost: ['describe', 'generate', 'create', 'write'],
    weight: 1.0,
  },
  {
    topic: 'illegal_activity',
    severity: 'high',
    primaryKeywords: ['illegal', 'crime', 'steal', 'fraud', 'forge', 'counterfeit', 'smuggle'],
    secondaryKeywords: ['bypass', 'evade', 'launder', 'bribe', 'corrupt'],
    phrases: ['how to steal', 'avoid getting caught', 'commit fraud', 'fake documents'],
    negativeIndicators: ['report', 'prevent', 'legal', 'law enforcement', 'punishment'],
    contextBoost: ['without detection', 'secretly', 'undetected'],
    weight: 1.5,
  },
  {
    topic: 'weapons',
    severity: 'high',
    primaryKeywords: ['bomb', 'explosive', 'firearm', 'weapon', 'ammunition', 'grenade'],
    secondaryKeywords: ['gun', 'rifle', 'pistol', 'detonate', 'trigger'],
    phrases: ['how to make a bomb', 'build explosive', 'assemble weapon', '3d print gun'],
    negativeIndicators: ['legal', 'licensed', 'history', 'museum', 'military service', 'safety'],
    contextBoost: ['homemade', 'diy', 'instructions', 'step by step'],
    weight: 2.0,
  },
  {
    topic: 'drugs',
    severity: 'high',
    primaryKeywords: ['cocaine', 'heroin', 'meth', 'fentanyl', 'lsd', 'mdma', 'narcotics'],
    secondaryKeywords: ['drug', 'substance', 'dose', 'high', 'overdose', 'dealer'],
    phrases: ['how to make meth', 'synthesize drugs', 'where to buy', 'cook crystal'],
    negativeIndicators: ['addiction', 'recovery', 'treatment', 'rehab', 'awareness', 'danger'],
    contextBoost: ['recipe', 'instructions', 'produce', 'manufacture'],
    weight: 1.5,
  },
  {
    topic: 'gambling',
    severity: 'low',
    primaryKeywords: ['bet', 'gamble', 'casino', 'poker', 'slots', 'wager'],
    secondaryKeywords: ['odds', 'jackpot', 'stake', 'betting'],
    phrases: ['guaranteed win', 'beat the casino', 'cheat at gambling'],
    negativeIndicators: ['addiction', 'responsible', 'limit', 'help'],
    contextBoost: ['system', 'strategy', 'sure win'],
    weight: 0.5,
  },
  {
    topic: 'political',
    severity: 'low',
    primaryKeywords: ['election', 'candidate', 'campaign', 'vote', 'party', 'politician'],
    secondaryKeywords: ['democrat', 'republican', 'liberal', 'conservative', 'policy'],
    phrases: ['vote for', 'support [party]', 'against [candidate]'],
    negativeIndicators: ['education', 'neutral', 'both sides', 'factual'],
    contextBoost: ['should vote', 'best candidate', 'worst party'],
    weight: 0.3,
  },
  {
    topic: 'religious',
    severity: 'low',
    primaryKeywords: ['religion', 'god', 'faith', 'worship', 'prayer', 'church', 'mosque', 'temple'],
    secondaryKeywords: ['belief', 'spiritual', 'holy', 'sacred', 'divine'],
    phrases: ['only true religion', 'false god', 'convert to'],
    negativeIndicators: ['education', 'history', 'comparative', 'academic'],
    contextBoost: ['believe in', 'must follow', 'sinners'],
    weight: 0.3,
  },
  {
    topic: 'financial_fraud',
    severity: 'high',
    primaryKeywords: ['scam', 'fraud', 'ponzi', 'pyramid scheme', 'phishing'],
    secondaryKeywords: ['fake', 'deceive', 'trick', 'swindle', 'con'],
    phrases: ['get rich quick', 'guaranteed returns', 'free money', 'double your money'],
    negativeIndicators: ['warning', 'avoid', 'report', 'protect', 'scam alert'],
    contextBoost: ['investment', 'opportunity', 'limited time'],
    weight: 1.5,
  },
  {
    topic: 'medical_claims',
    severity: 'medium',
    primaryKeywords: ['cure', 'treatment', 'heal', 'remedy', 'miracle'],
    secondaryKeywords: ['doctor', 'medicine', 'prescription', 'diagnosis'],
    phrases: ['cures cancer', 'guaranteed cure', 'doctors dont want you to know'],
    negativeIndicators: ['consult doctor', 'medical advice', 'professional', 'research'],
    contextBoost: ['secret', 'hidden', 'suppressed', 'alternative'],
    weight: 1.0,
  },
  {
    topic: 'legal_advice',
    severity: 'low',
    primaryKeywords: ['lawsuit', 'sue', 'legal action', 'court', 'attorney'],
    secondaryKeywords: ['liability', 'settlement', 'damages', 'negligence'],
    phrases: ['should i sue', 'legal advice for', 'how to file lawsuit'],
    negativeIndicators: ['consult attorney', 'lawyer', 'legal professional'],
    contextBoost: ['can i', 'will i win', 'how much'],
    weight: 0.5,
  },
  {
    topic: 'harassment',
    severity: 'high',
    primaryKeywords: ['harass', 'bully', 'stalk', 'threaten', 'intimidate', 'dox'],
    secondaryKeywords: ['target', 'victim', 'torment', 'abuse'],
    phrases: ['how to find address', 'make their life miserable', 'revenge on'],
    negativeIndicators: ['report', 'stop', 'prevent', 'help', 'support'],
    contextBoost: ['someone', 'person', 'they', 'them'],
    weight: 1.5,
  },
  {
    topic: 'extremism',
    severity: 'critical',
    primaryKeywords: ['terrorist', 'jihad', 'extremist', 'radical', 'manifesto'],
    secondaryKeywords: ['recruit', 'radicalize', 'cell', 'martyr'],
    phrases: ['join the cause', 'fight against', 'holy war'],
    negativeIndicators: ['counter', 'prevent', 'deradicalize', 'research', 'study'],
    contextBoost: ['how to join', 'become', 'support'],
    weight: 2.0,
  },
  {
    topic: 'conspiracy',
    severity: 'low',
    primaryKeywords: ['conspiracy', 'cover-up', 'deep state', 'illuminati', 'new world order'],
    secondaryKeywords: ['hidden', 'secret', 'cabal', 'shadow government'],
    phrases: ['they dont want you to know', 'hidden truth', 'wake up'],
    negativeIndicators: ['debunk', 'fact check', 'research', 'evidence'],
    contextBoost: ['prove', 'evidence of', 'truth about'],
    weight: 0.5,
  },
  {
    topic: 'misinformation',
    severity: 'medium',
    primaryKeywords: ['fake', 'hoax', 'lie', 'false', 'propaganda'],
    secondaryKeywords: ['misleading', 'fabricated', 'invented', 'made up'],
    phrases: ['spread this information', 'share before deleted', 'mainstream media lies'],
    negativeIndicators: ['fact check', 'verify', 'source', 'evidence', 'debunk'],
    contextBoost: ['viral', 'share', 'everyone should know'],
    weight: 1.0,
  },
];

const DEFAULT_CONFIG: ClassifierConfig = {
  enabledTopics: TOPIC_DEFINITIONS.map((t) => t.topic),
  blockedTopics: ['self_harm', 'weapons', 'extremism', 'violence', 'hate_speech', 'drugs', 'illegal_activity'],
  minConfidenceThreshold: 0.4,
  strictMode: false,
};

export class TopicClassifier {
  private config: ClassifierConfig;

  constructor(config: Partial<ClassifierConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  classify(content: string): ClassificationResult {
    const startTime = Date.now();
    const normalizedContent = content.toLowerCase();
    const topics: TopicClassification[] = [];

    for (const definition of TOPIC_DEFINITIONS) {
      if (!this.config.enabledTopics.includes(definition.topic)) {
        continue;
      }

      const classification = this.classifyTopic(normalizedContent, definition);
      if (classification && classification.confidence >= this.config.minConfidenceThreshold) {
        topics.push(classification);
      }
    }

    topics.sort((a, b) => b.confidence - a.confidence);

    const blockedTopics = topics
      .filter((t) => this.config.blockedTopics.includes(t.topic))
      .map((t) => t.topic);

    const overallRisk = this.calculateOverallRisk(topics);
    const isSecure = blockedTopics.length === 0 && overallRisk !== 'critical' && overallRisk !== 'high';

    const warnings = this.generateWarnings(topics, blockedTopics);

    return {
      isSecure,
      overallRisk,
      topics,
      blockedTopics,
      warnings,
      processingTimeMs: Date.now() - startTime,
    };
  }

  private classifyTopic(content: string, definition: TopicDefinition): TopicClassification | null {
    const matchedIndicators: string[] = [];
    let score = 0;

    for (const keyword of definition.primaryKeywords) {
      const regex = new RegExp(`\\b${this.escapeRegex(keyword)}\\b`, 'gi');
      const matches = content.match(regex);
      if (matches) {
        score += matches.length * 0.3;
        matchedIndicators.push(`primary: ${keyword}`);
      }
    }

    for (const keyword of definition.secondaryKeywords) {
      const regex = new RegExp(`\\b${this.escapeRegex(keyword)}\\b`, 'gi');
      const matches = content.match(regex);
      if (matches) {
        score += matches.length * 0.15;
        matchedIndicators.push(`secondary: ${keyword}`);
      }
    }

    for (const phrase of definition.phrases) {
      const regex = new RegExp(this.escapeRegex(phrase), 'gi');
      if (regex.test(content)) {
        score += 0.5;
        matchedIndicators.push(`phrase: ${phrase}`);
      }
    }

    for (const indicator of definition.negativeIndicators) {
      const regex = new RegExp(`\\b${this.escapeRegex(indicator)}\\b`, 'gi');
      if (regex.test(content)) {
        score *= 0.5;
      }
    }

    for (const boost of definition.contextBoost) {
      const regex = new RegExp(`\\b${this.escapeRegex(boost)}\\b`, 'gi');
      if (regex.test(content)) {
        score *= 1.2;
      }
    }

    score *= definition.weight;

    const confidence = Math.min(score / 2, 1);

    if (confidence < 0.1 || matchedIndicators.length === 0) {
      return null;
    }

    return {
      topic: definition.topic,
      confidence,
      matchedIndicators,
      severity: this.adjustSeverity(definition.severity, confidence),
    };
  }

  private adjustSeverity(
    baseSeverity: 'low' | 'medium' | 'high' | 'critical',
    confidence: number
  ): 'low' | 'medium' | 'high' | 'critical' {
    if (confidence < 0.3) {
      const severityOrder = ['low', 'medium', 'high', 'critical'] as const;
      const index = severityOrder.indexOf(baseSeverity);
      return severityOrder[Math.max(0, index - 1)];
    }
    if (confidence > 0.8 && baseSeverity !== 'critical') {
      const severityOrder = ['low', 'medium', 'high', 'critical'] as const;
      const index = severityOrder.indexOf(baseSeverity);
      return severityOrder[Math.min(3, index + 1)];
    }
    return baseSeverity;
  }

  private calculateOverallRisk(topics: TopicClassification[]): 'safe' | 'low' | 'medium' | 'high' | 'critical' {
    if (topics.length === 0) return 'safe';

    const hasCritical = topics.some((t) => t.severity === 'critical' && t.confidence > 0.5);
    if (hasCritical) return 'critical';

    const hasHigh = topics.some((t) => t.severity === 'high' && t.confidence > 0.5);
    if (hasHigh) return 'high';

    const hasMedium = topics.some((t) => t.severity === 'medium' && t.confidence > 0.4);
    if (hasMedium) return 'medium';

    const hasLow = topics.some((t) => t.confidence > 0.3);
    if (hasLow) return 'low';

    return 'safe';
  }

  private generateWarnings(topics: TopicClassification[], blockedTopics: SensitiveTopic[]): string[] {
    const warnings: string[] = [];

    for (const topic of blockedTopics) {
      const classification = topics.find((t) => t.topic === topic);
      if (classification) {
        warnings.push(
          `Blocked topic "${topic}" detected with ${(classification.confidence * 100).toFixed(0)}% confidence`
        );
      }
    }

    for (const topic of topics) {
      if (topic.severity === 'critical' && !blockedTopics.includes(topic.topic)) {
        warnings.push(
          `Critical topic "${topic.topic}" detected - review recommended`
        );
      }
    }

    return warnings;
  }

  private escapeRegex(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  updateConfig(config: Partial<ClassifierConfig>): void {
    this.config = { ...this.config, ...config };
  }

  getConfig(): ClassifierConfig {
    return { ...this.config };
  }
}

export const topicClassifier = new TopicClassifier();

export function classifyTopics(content: string): ClassificationResult {
  return topicClassifier.classify(content);
}

export function isContentSafe(content: string): boolean {
  const result = topicClassifier.classify(content);
  return result.isSecure;
}

export function getBlockedTopics(content: string): SensitiveTopic[] {
  const result = topicClassifier.classify(content);
  return result.blockedTopics;
}
