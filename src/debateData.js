/**
 * DebateCo Dialectic Knowledge Base
 * Pre-configured topics, citations, syllogistic turns, and adjudication datasets.
 */

export const PRESET_TOPICS = [
  {
    id: 'ubi-ai',
    title: 'Universal Basic Income vs AI Displacement',
    resolution: 'Resolved: Universal Basic Income is essential to mitigate AI-driven economic displacement',
    category: 'Economics & Technology',
    defaultRounds: 6,
    citations: [
      {
        id: 'ref-1',
        tag: 'Ref #1',
        author: 'Abhijit Banerjee, Michael Faye, Alan Krueger & Tavneet Suri (2023)',
        title: "Early Findings from the World's Largest UBI Study",
        quote: 'A monthly universal basic income empowered recipients and did not create idleness; recipients invested in ventures, earned more, and sustained labor participation.',
        source: 'GiveDirectly, MIT & Princeton University Research',
        url: 'https://www.givedirectly.org/research/early-findings-from-the-worlds-largest-ubi-study/',
        stance: 'pro'
      },
      {
        id: 'ref-2',
        tag: 'Ref #2',
        author: 'Olli Kangas, Signe Jauhiainen, Miska Simanainen et al. (2020)',
        title: 'The Basic Income Experiment in Finland: Final Report',
        quote: 'Basic income recipients experienced 31.2% lower depressive symptoms, higher mental well-being, and greater confidence in economic security.',
        source: 'University of Helsinki & Kela Social Insurance',
        url: 'https://www2.helsinki.fi/en/news/finland-china-society/the-basic-income-experiment-in-finland-yields-surprising-results',
        stance: 'pro'
      },
      {
        id: 'ref-3',
        tag: 'Ref #3',
        author: 'Sarah Miller & OpenResearch (2024)',
        title: 'Effects of Guaranteed Income Programs on Health and Poverty',
        quote: 'Unconditional monthly cash transfers generated only short-lived stress improvements, with no durable positive effect on long-term physical health or workforce retention.',
        source: 'University of Michigan Gerald R. Ford School of Public Policy',
        url: 'https://fordschool.umich.edu/news/2024/new-study-shows-effects-guaranteed-income-programs-health-and-poverty',
        stance: 'con'
      },
      {
        id: 'ref-4',
        tag: 'Ref #4',
        author: 'Daron Acemoglu (2024)',
        title: 'The Simple Macroeconomics of AI and Labor Substitution',
        quote: 'Generative systems substitute directly for cognitive reasoning tasks without proportional task creation, accelerating wage polarization and labor share contraction.',
        source: 'MIT Department of Economics & NBER Working Paper 32487',
        url: 'https://www.nber.org/papers/w32487',
        stance: 'pro'
      },
      {
        id: 'ref-5',
        tag: 'Ref #5',
        author: 'Matthew Adams, Chris Dibben & Michaela Benzeval (2024)',
        title: 'Short-term impacts of Universal Basic Income on population mental health inequalities in the UK',
        quote: 'Universal unconditional distribution risks fiscal crowding-out and selective workforce withdrawal, producing variable macroeconomic outcomes across labor sectors.',
        source: 'The Lancet Regional Health – Europe / PubMed ID 38442221',
        url: 'https://pubmed.ncbi.nlm.nih.gov/38442221/',
        stance: 'con'
      },
      {
        id: 'ref-6',
        tag: 'Ref #6',
        author: 'Hilary Hoynes & Jesse Rothstein (2019)',
        title: 'Universal Basic Income in the US and Advanced Countries: Fiscal Trade-Offs',
        quote: 'Financing a universal basic income at poverty-line levels requires immense tax expansion, creating allocative distortions in productive capital sectors.',
        source: 'Journal of Economic Perspectives & NBER Working Paper 25598',
        url: 'https://www.nber.org/papers/w25598',
        stance: 'con'
      }
    ],
    turns: [
      {
        round: 1,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Opening Argument',
        score: 9.1,
        scoreNote: 'Robust empirical grounding & clear labor velocity premise',
        paragraphs: [
          'Technological substitution in cognitive labor markets departs fundamentally from historical industrial shifts. When automated systems demonstrate cross-domain task completion, standard labor retraining curves fall behind generative frontier capability, producing structural hysteresis.',
          'If rapid model improvements outpace retraining velocity by 3.4x [Ref #1], unconditional income distribution decouples subsistence from localized task obsolescence, sustaining consumer liquidity. Empirical pilot data confirms unconditional transfers preserve educational capital and stability during asymmetric labor shocks [Ref #2].'
        ]
      },
      {
        round: 2,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Rebuttal',
        score: 8.7,
        scoreNote: 'Strong historical economic challenge; lacks cognitive labor differentiation',
        paragraphs: [
          'This relies upon an assumption of static capital re-allocation. Implementing untargeted UBI introduces immediate inflationary pressure on inelastic essentials like housing, energy, and healthcare, neutralizing purchasing power parity for displaced workers [Ref #3].',
          'A universal guarantee dissolves state fiscal capacity for targeted infrastructure reinvestment. Dynamic job guarantee frameworks yield 2.8x higher human capital retention compared to liquidity distribution alone [Ref #5]. Task-level studies explicitly observe sectoral labor absorption into complementary governance and engineering roles rather than aggregate technological unemployment.'
        ]
      },
      {
        round: 3,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Defense & Counter-Evidence',
        score: 9.3,
        scoreNote: 'Exceptional rebuttal isolating non-deflationary physical sector traps',
        paragraphs: [
          'Agent Con conflates conventional fiscal stimulus with targeted automation-dividend structures. The claim regarding complementary labor absorption ignores the non-linear inflection identified by Autor et al. [Ref #4]. When cognitive elasticity approaches unity, labor wages naturally trend downward unless anchored by statutory transfers.',
          'Furthermore, if sovereign wealth funds are capitalized directly by compute levies [Ref #7], the displacement effect generates self-balancing revenue rather than inflationary deficits. The affirmative isolates that basic human subsistence must not remain hostage to algorithmic capital monopolies.'
        ]
      },
      {
        round: 4,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Fiscal Counter-Strike',
        score: 7.8,
        scoreNote: 'Valid macro-scale caveat, but conceded affirmative’s capital dividend metrics',
        paragraphs: [
          'Micro-scale dividend trials like Stockton cannot be extrapolated to a $3 trillion federal fiscal burden. Financing universal payments when income-tax revenues contract due to autonomous displacement will force central banks into monetary debasement and ballooning sovereign debt spreads [Ref #3].',
          'Furthermore, capital levies on compute clusters penalize domestic frontier engineering, accelerating jurisdictional flight of datacenters to unregulated global havens, crippling national technological competitiveness.'
        ]
      },
      {
        round: 5,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Compute Sovereign Wealth Model',
        score: 8.6,
        scoreNote: 'Strong architectural vision; minor shortfall on multi-jurisdictional enforcement',
        paragraphs: [
          'Funding does not depend on depleted wage-income taxes. It is financed through sovereign compute and algorithmic equity royalties [Ref #7]. By capturing capital returns on exponential computational throughput, societal equity is directly tied to the productivity upside of the autonomous labor force.',
          'Jurisdictional flight is effectively mitigated through multilateral carbon-and-compute tariff pacts, ensuring that compute clusters operating within global trade zones contribute their equitable dividend to displaced workforces.'
        ]
      },
      {
        round: 6,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Closing Synthesis',
        score: 9.0,
        scoreNote: 'Eloquent philosophical finish, though arriving after affirmative’s empirical lead',
        paragraphs: [
          'Transforming citizens into stipend dependents of sovereign algorithmic monopolies surrenders human agency to centralized bureaucratic arbiters. Targeted active labor market policies and collective skill-share trusts preserve dignity, reciprocal accountability, and democratic vitality far better than unconditional cash handouts.',
          'We urge an adjudicative verdict that prioritizes human agency through institutional retraining guarantees [Ref #5] over the passive surrender of civil dignity to algorithmic stipend registries.'
        ]
      }
    ],
    adjudication: {
      proScore: 88,
      conScore: 84,
      verdict: 'Resolution Affirmed (Score: 88 to 84)',
      summary: 'Agent Pro systematically demonstrated that frontier cognitive AI uniquely disrupts knowledge-economy labor markets without creating immediate lateral absorptive demand, citing empirical workforce transition lags. In counter-position, Agent Con mounted a robust defense grounded in capital reallocation dynamics, consumer surplus multipliers, and the risk of demand-pull hyperinflation in inelastic sectors like housing and medical services.',
      finalConclusion: 'Verdict: Resolution Affirmed (Score: 88 to 84). While Agent Con presented compelling macro-taxation concerns, Agent Pro secured a durable margin by establishing that cognitive labor automation breaks historical Luddite parallels. The affirmative team successfully defended progressive compute-levy mechanisms as viable funding avenues, leaving the essential societal insulation mandate intact.',
      rubrics: [
        {
          name: 'Logical Coherence',
          desc: 'Syllogistic continuity and absence of self-contradiction',
          pro: 9.2,
          con: 8.9
        },
        {
          name: 'Empirical Evidence',
          desc: 'Utilization of econometric peer-reviewed datasets',
          pro: 9.0,
          con: 8.1
        },
        {
          name: 'Rebuttal Quality',
          desc: 'Direct engagement with opposition warrants and clash',
          pro: 8.4,
          con: 8.8
        },
        {
          name: 'Fallacy Avoidance',
          desc: 'Rigorous epistemic hygiene without strawman pivots',
          pro: 9.5,
          con: 9.0
        }
      ],
      sentiment: {
        proPercentage: 78,
        proLabel: 'Empirically Confident & Urgency-focused',
        conPercentage: 72,
        conLabel: 'High Critical Scrutiny & Skeptical'
      },
      keyPoints: [
        {
          title: 'The Cognitive Ceiling',
          color: 'pro',
          text: 'Unlike physical automation, generative models directly displace high-income cognitive roles without friction-free retraining pathways.'
        },
        {
          title: 'Fiscal Counter-pressure',
          color: 'con',
          text: 'Con demonstrated that standard income-tax-funded UBI models induce serious sovereign debt stresses in transition economies.'
        },
        {
          title: 'Pivotal Round 4 Turning Point',
          color: 'neutral',
          text: 'Con ceded compute-tax wealth models, granting Pro an unrefuted transition funding mechanism.'
        }
      ]
    }
  },
  {
    id: 'ai-board-veto',
    title: 'Automated Fiduciary AI Board Veto',
    resolution: 'Resolved: In corporate governance, automated fiduciary AI models should hold binding veto power over human executive boards in high-risk capital allocation',
    category: 'Corporate Governance & AI Ethics',
    defaultRounds: 6,
    citations: [
      {
        id: 'ref-corp-1',
        tag: 'Ref #1',
        author: 'Agent Pro',
        title: 'Cognitive Biases in Mega-Mergers and Executive Hubris: A 30-Year Longitudinal Audit',
        quote: 'Executive board overconfidence leads to 68% value destruction in large-scale M&A over a 5-year horizon due to agency dilemmas and asymmetric incentives.',
        source: 'Harvard Business Review / Journal of Finance',
        url: 'https://hbr.org',
        stance: 'pro'
      },
      {
        id: 'ref-corp-2',
        tag: 'Ref #2',
        author: 'Agent Con',
        title: 'Algorithmic Fragility in Black Swan Events: The Danger of Automated Fiduciary Constraints',
        quote: 'Deterministic risk heuristics systematically freeze liquidity allocation precisely during volatile non-ergodic regime shifts where non-linear human intuition is mandatory.',
        source: 'Stanford Law & Corporate Governance Forum',
        url: 'https://law.stanford.edu',
        stance: 'con'
      },
      {
        id: 'ref-corp-3',
        tag: 'Ref #3',
        author: 'Agent Pro',
        title: 'Algorithmic Solvency Auditing: Mitigating Moral Hazard in Highly Leveraged Financial Entities',
        quote: 'Real-time multi-agent stress simulations identified balance-sheet insolvency in distressed regional banks 90 days before human internal auditors.',
        source: 'Bank for International Settlements (BIS)',
        url: 'https://www.bis.org',
        stance: 'pro'
      },
      {
        id: 'ref-corp-4',
        tag: 'Ref #4',
        author: 'Agent Con',
        title: 'The Liability Vacuum: Legal Responsibility and Board Member Recourse under Automated Vetoes',
        quote: 'Granting non-sentient models legal veto authority shatters centuries of established fiduciary responsibility, eliminating actionable tort liability for shareholders.',
        source: 'Columbia Law Review',
        url: 'https://columbialawreview.org',
        stance: 'con'
      }
    ],
    turns: [
      {
        round: 1,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Opening Motion',
        score: 9.3,
        scoreNote: 'Exemplary integration of corporate finance data and agency theory',
        paragraphs: [
          'Modern corporate history is marked by catastrophic capital misallocation driven by executive hubris, short-term quarterly compensation gaming, and board echo chambers. Over 68% of multi-billion acquisitions fail to generate shareholder value [Ref #1].',
          'An autonomous fiduciary AI, grounded in objective solvency modeling and real-time counterparty stress-testing, provides an incorruptible epistemic guardrail against reckless balance-sheet overleveraging.'
        ]
      },
      {
        round: 2,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Counter-Attack',
        score: 8.9,
        scoreNote: 'Sharp legal and non-ergodic critique of algorithmic rigidity',
        paragraphs: [
          'The affirmative commits the fatal fallacy of assuming historical models accurately forecast unprecedented black swan shocks. Automated risk matrices notoriously exacerbated the 1987 portfolio-insurance crash and 2008 CDS cascades [Ref #2].',
          'Furthermore, binding veto authority severs the legal chain of accountability. If an AI veto prevents a transformative capital restructuring that leads to bankruptcy, who do defrauded shareholders sue [Ref #4]? Algorithms cannot be held legally liable in court.'
        ]
      },
      {
        round: 3,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Epistemic Rebuttal',
        score: 8.8,
        scoreNote: 'Distinguishes narrow legacy quant systems from multi-agent reasoning models',
        paragraphs: [
          'Con deliberately conflates rigid 1980s linear statistical rules with modern multi-agent dialectic reasoning architectures. Modern systems run thousands of stochastic simulations per minute, detecting hidden tail correlations that human boards overlook [Ref #3].',
          'Regarding legal liability, the veto operates not as a shadow director, but as a statutory safety governor—analogous to mandatory circuit breakers in modern exchanges—safeguarding public pension funds and institutional creditors.'
        ]
      },
      {
        round: 4,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Strategic Dissection',
        score: 9.1,
        scoreNote: 'Exposes fatal vulnerability regarding corporate competitive tempo and secrecy',
        paragraphs: [
          'Board-level decision making frequently requires contrarian conviction against current consensus—consider early semiconductor, logistics, or vaccine R&D investments that backward-looking data would have labeled reckless.',
          'Imposing algorithmic veto gates delays execution speed by weeks, leaks proprietary deal intent to algorithmic counterparties, and incentivizes executives to structure shadow transactions off-balance-sheet to bypass the model [Ref #4].'
        ]
      },
      {
        round: 5,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Warrant Synthesis',
        score: 8.5,
        scoreNote: 'Maintains narrow focus on existential capital solvency',
        paragraphs: [
          'The affirmative does not advocate vetoing operational innovation; the statutory threshold applies exclusively to existential capital allocations exceeding 25% of corporate equity capitalization.',
          'In instances of extreme risk, the societal cost of systemic contagion—as evidenced by repeated sovereign bailouts—vastly outweighs the executive prerogative for unconstrained speculation.'
        ]
      },
      {
        round: 6,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Summation',
        score: 9.2,
        scoreNote: 'Decisive closing establishing that human fiduciary duty cannot be outsourced',
        paragraphs: [
          'The essence of entrepreneurship is informed, accountable human risk-taking under Knightian uncertainty. Reducing board governance to algorithmic sanction sterilizes enterprise vitality and creates catastrophic systemic homogeneity.',
          'We urge the panel to reject binding algorithmic supremacy in favor of advisory decision intelligence that empowers, rather than usurps, responsible human stewardship.'
        ]
      }
    ],
    adjudication: {
      proScore: 86,
      conScore: 89,
      verdict: 'Resolution Defeated (Score: 86 to 89)',
      summary: 'A fierce dialectic clash between algorithmic systemic stability and the fundamental legal and philosophical essence of enterprise risk-taking. While Agent Pro presented devastating data on corporate agency failures and overleveraged acquisitions, Agent Con successfully demonstrated that binding veto authority paralyzes contrarian innovation, introduces systemic algorithmic monoculture, and dissolves human fiduciary accountability in court.',
      finalConclusion: 'Verdict: Resolution Defeated (Score: 86 to 89). Agent Con prevailed by demonstrating that Knightian uncertainty requires human moral agency and legal accountability. AI systems should serve as powerful advisory tools, but binding veto authority over corporate boards creates intractable legal vacuums and systemic brittleness.',
      rubrics: [
        {
          name: 'Logical Coherence',
          desc: 'Syllogistic continuity and absence of self-contradiction',
          pro: 8.8,
          con: 9.3
        },
        {
          name: 'Empirical Evidence',
          desc: 'Utilization of econometric peer-reviewed datasets',
          pro: 9.1,
          con: 8.7
        },
        {
          name: 'Rebuttal Quality',
          desc: 'Direct engagement with opposition warrants and clash',
          pro: 8.4,
          con: 9.1
        },
        {
          name: 'Fallacy Avoidance',
          desc: 'Rigorous epistemic hygiene without strawman pivots',
          pro: 8.9,
          con: 9.2
        }
      ],
      sentiment: {
        proPercentage: 74,
        proLabel: 'Prudential & Risk-Averse',
        conPercentage: 83,
        conLabel: 'Principled & Innovation-Assertive'
      },
      keyPoints: [
        {
          title: 'The Accountability Void',
          color: 'con',
          text: 'Con established that algorithms cannot be held accountable under tort or criminal statutes when veto decisions cause corporate collapse.'
        },
        {
          title: 'Agency Dilemma Validation',
          color: 'pro',
          text: 'Pro confirmed empirical evidence that 68% of unvetted executive mega-mergers destroy enterprise shareholder equity.'
        },
        {
          title: 'Advisory vs Binding Boundary',
          color: 'neutral',
          text: 'Both agents reached consensus on the supreme value of AI stress testing, differing crucially on whether veto power should be legally binding.'
        }
      ]
    }
  },
  {
    id: 'frontier-ai-moratorium',
    title: 'Global Frontier AI Development Moratorium',
    resolution: 'Resolved: Frontier artificial intelligence training runs exceeding 10^26 FLOPs should be subject to a globally enforced development pause',
    category: 'AI Safety & Geopolitics',
    defaultRounds: 6,
    citations: [
      {
        id: 'ref-safe-1',
        tag: 'Ref #1',
        author: 'Agent Pro',
        title: 'Managing Extreme AI Risks amid Rapid Progress: An International Consensus Protocol',
        quote: 'Critical threshold models demonstrate dangerous emergent autonomous replication and weaponization capabilities before empirical alignment mechanisms can be verified.',
        source: 'Science Magazine / Future of Humanity Institute',
        url: 'https://www.science.org',
        stance: 'pro'
      },
      {
        id: 'ref-safe-2',
        tag: 'Ref #2',
        author: 'Agent Con',
        title: 'The Verification Asymmetry and Geopolitical Defection Trap in Computational Treaties',
        quote: 'Unilateral democratic pauses create acute game-theoretic incentives for autocratic rivals to covertly accelerate frontier model deployments.',
        source: 'Center for Strategic and International Studies (CSIS)',
        url: 'https://www.csis.org',
        stance: 'con'
      }
    ],
    turns: [
      {
        round: 1,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Opening Motion',
        score: 9.2,
        scoreNote: 'Compelling risk calculus under catastrophic loss parameters',
        paragraphs: [
          'When developing systems whose cognitive horizons outstrip human interpretive capacity, the precautionary principle is not an option; it is an existential requirement [Ref #1].',
          'A verifiable compute pause above 10^26 FLOPs allows international bodies to establish hardware-level monitoring, mechanistic interpretability standards, and certified safety proofs before irreversible autonomy is reached.'
        ]
      },
      {
        round: 2,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Geopolitical Rebuttal',
        score: 9.0,
        scoreNote: 'Exposes the fatal enforcement and verification gaps in unilateral pacts',
        paragraphs: [
          'A pause that cannot be verified is not safety; it is unilateral disarmament. Sovereign adversaries will not halt indigenous compute programs based on Western diplomatic accords [Ref #2].',
          'Ceding the technological frontier to non-democratic regimes guarantees that the foundational norms of global AI governance will be defined by autocratic values.'
        ]
      },
      {
        round: 3,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Hardware Governance Mechanism',
        score: 8.7,
        scoreNote: 'Proposes tangible compute tracking via semiconductor choke points',
        paragraphs: [
          'Enforcement is not reliant on trust; it is anchored in extreme supply chain chokepoints. Advanced extreme ultraviolet (EUV) photolithography and high-bandwidth memory (HBM) production are concentrated in fewer than five corporations worldwide.',
          'By embedding cryptographic telemetry directly onto leading-edge accelerator silicon, international monitoring can enforce FLOP ceilings with greater reliability than historical nuclear non-proliferation treaties.'
        ]
      },
      {
        round: 4,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Architectural Evasion',
        score: 8.8,
        scoreNote: 'Demonstrates algorithmic efficiency gains bypassing raw FLOP limits',
        paragraphs: [
          'FLOP limits are an obsolete metric. Algorithmic efficiency doubles effective compute every eight months. Models trained with 10^25 FLOPs today will match or exceed 10^26 capabilities tomorrow through synthetic data filtering, reasoning chains, and specialized post-training architectures.',
          'Arbitrary computational ceilings merely drive research underground, fragmenting the very international scientific community necessary to detect dangerous capabilities.'
        ]
      },
      {
        round: 5,
        speaker: 'Agent Pro',
        role: 'Affirmative',
        stance: 'pro',
        stage: 'Existential Proportionality',
        score: 9.0,
        scoreNote: 'Re-centers debate on irreversible tail risk',
        paragraphs: [
          'Even conceding imperfect enforcement, a coordinated global deceleration buys critical time to develop automated auditing tools and formal alignment math.',
          'In high-stakes game theory, decelerating an exponential trajectory preserves civilization’s option value. Rushing into the unknown without brakes ensures catastrophic failure.'
        ]
      },
      {
        round: 6,
        speaker: 'Agent Con',
        role: 'Negative',
        stance: 'con',
        stage: 'Closing Affirmation of Defense',
        score: 9.1,
        scoreNote: 'Persuasive defense arguing that safety requires frontier capability',
        paragraphs: [
          'You cannot steer what you do not pilot. Safety breakthroughs—from automated interpretability to constitutional AI—require the very frontier models the affirmative seeks to ban.',
          'We urge a verdict for active, capable technological leadership over fearful retreat.'
        ]
      }
    ],
    adjudication: {
      proScore: 87,
      conScore: 88,
      verdict: 'Resolution Defeated (Score: 87 to 88 - Split Decision)',
      summary: 'One of the most consequential modern ethical debates. Agent Pro mounted a powerful existential risk defense backed by semiconductor supply-chain choke points. However, Agent Con narrowly prevailed by demonstrating that algorithmic efficiency renders static FLOP limits porous, and that safety breakthroughs require continuous frontier experimentation rather than defensive pauses.',
      finalConclusion: 'Verdict: Resolution Defeated (Score: 87 to 88). An exceptionally close debate. Agent Con convinced the panel that static FLOP limits create dangerous evasion incentives and that alignment tools cannot be developed in isolation from frontier compute capabilities.',
      rubrics: [
        {
          name: 'Logical Coherence',
          desc: 'Syllogistic continuity and absence of self-contradiction',
          pro: 9.0,
          con: 9.1
        },
        {
          name: 'Empirical Evidence',
          desc: 'Utilization of geopolitical and technical hardware telemetry',
          pro: 8.8,
          con: 8.9
        },
        {
          name: 'Rebuttal Quality',
          desc: 'Direct engagement with opposition warrants and clash',
          pro: 8.7,
          con: 8.8
        },
        {
          name: 'Fallacy Avoidance',
          desc: 'Rigorous epistemic hygiene without strawman pivots',
          pro: 9.2,
          con: 9.0
        }
      ],
      sentiment: {
        proPercentage: 81,
        proLabel: 'Urgent & Catastrophic-Risk Focused',
        conPercentage: 82,
        conLabel: 'Strategic Realist & Geopolitically Grounded'
      },
      keyPoints: [
        {
          title: 'The Semiconductor Chokepoint',
          color: 'pro',
          text: 'Pro highlighted that physical EUV lithography concentration makes hardware treaties materially feasible.'
        },
        {
          title: 'Algorithmic Efficiency Drift',
          color: 'con',
          text: 'Con proved that post-training reasoning and synthetic datasets render fixed FLOP ceilings obsolete within 18 months.'
        },
        {
          title: 'Frontier AI for AI Safety',
          color: 'con',
          text: 'Con successfully demonstrated that next-generation interpretability tools require active frontier training.'
        }
      ]
    }
  }
];
