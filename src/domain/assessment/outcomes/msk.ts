import type { OutcomeScale } from './types';

const DIFFICULTY_0_4 = [
  { value: 0, label: 'Extreme Difficulty or Unable to Perform Activity' },
  { value: 1, label: 'Quite a Bit of Difficulty' },
  { value: 2, label: 'Moderate Difficulty' },
  { value: 3, label: 'A Little Bit of Difficulty' },
  { value: 4, label: 'No Difficulty' },
] as const;

const NONE_TO_EXTREME_0_4 = [
  { value: 0, label: 'None' },
  { value: 1, label: 'Mild' },
  { value: 2, label: 'Moderate' },
  { value: 3, label: 'Severe' },
  { value: 4, label: 'Extreme' },
] as const;

const QD_DIFFICULTY_1_5 = [
  { value: 1, label: 'No difficulty' },
  { value: 2, label: 'Mild difficulty' },
  { value: 3, label: 'Moderate difficulty' },
  { value: 4, label: 'Severe difficulty' },
  { value: 5, label: 'Unable' },
] as const;

const QD_INTERFERENCE_1_5 = [
  { value: 1, label: 'Not at all' },
  { value: 2, label: 'Slightly' },
  { value: 3, label: 'Moderately' },
  { value: 4, label: 'Quite a bit' },
  { value: 5, label: 'Extremely' },
] as const;

const QD_LIMITED_1_5 = [
  { value: 1, label: 'Not limited at all' },
  { value: 2, label: 'Slightly limited' },
  { value: 3, label: 'Moderately limited' },
  { value: 4, label: 'Very limited' },
  { value: 5, label: 'Unable' },
] as const;

const QD_SEVERITY_1_5 = [
  { value: 1, label: 'None' },
  { value: 2, label: 'Mild' },
  { value: 3, label: 'Moderate' },
  { value: 4, label: 'Severe' },
  { value: 5, label: 'Extreme' },
] as const;

const QD_SLEEP_1_5 = [
  { value: 1, label: 'No difficulty' },
  { value: 2, label: 'Mild difficulty' },
  { value: 3, label: 'Moderate difficulty' },
  { value: 4, label: 'Severe difficulty' },
  { value: 5, label: 'So much difficulty that I can’t sleep' },
] as const;

const OKS_TROUBLE_4_0 = [
  { value: 4, label: 'No trouble at all' },
  { value: 3, label: 'Very little trouble' },
  { value: 2, label: 'Moderate trouble' },
  { value: 1, label: 'Extreme difficulty' },
  { value: 0, label: 'Impossible to do' },
] as const;

const OKS_EASILY_4_0 = [
  { value: 4, label: 'Yes, easily' },
  { value: 3, label: 'With a little difficulty' },
  { value: 2, label: 'With moderate difficulty' },
  { value: 1, label: 'With extreme difficulty' },
  { value: 0, label: 'No, impossible' },
] as const;

const KOOS_JR_INTERVAL_TABLE: readonly number[] = [
  100.0, 91.975, 84.6, 79.914, 76.332, 73.342, 70.704, 68.284, 65.994, 63.776, 61.583, 59.381,
  57.14, 54.84, 52.465, 50.012, 47.487, 44.905, 42.281, 39.625, 36.931, 34.174, 31.307, 28.251,
  24.875, 20.941, 15.939, 8.291, 0.0,
];

const HOOS_JR_INTERVAL_TABLE: readonly number[] = [
  100.0, 92.34, 85.257, 80.55, 76.776, 73.472, 70.426, 67.516, 64.664, 61.815, 58.93, 55.985,
  52.965, 49.858, 46.652, 43.335, 39.902, 36.363, 32.735, 29.009, 25.103, 20.805, 15.633, 8.104,
  0.0,
];

/**
 * Musculoskeletal scales. Item wording is copied from the published forms (compared against the extracted source texts,
 * 2026-11-28; only obvious typos fixed) and every scale is switched on by the owner's decision. Wording and
 * credit lines stay as on the forms. MCIDs and PRTEE's missing-answer limits still await a physio check.
 */
export const MSK_SCALES: readonly OutcomeScale[] = [
  {
    id: 'psfs',
    short: 'PSFS',
    name: 'Patient-Specific Functional Scale',
    kind: 'psfs',
    lens: 'msk',
    direction: 'higher',
    min: 0,
    max: 10,
    unit: '/10',
    mcid: 2,
    source: 'Stratford P, et al. Physiotherapy Canada 1995;47:258–263',
    verified: true,
  },
  {
    id: 'groc',
    short: 'GROC',
    name: 'Global Rating of Change',
    kind: 'groc',
    lens: 'msk',
    direction: 'higher',
    min: -7,
    max: 7,
    unit: '',
    mcid: 3,
    source: 'Jaeschke R, et al. Controlled Clinical Trials 1989;10:407–415',
    verified: true,
  },
  {
    id: 'lefs',
    short: 'LEFS',
    name: 'The Lower Extremity Functional Scale',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Hip', 'Knee', 'Ankle / Foot'],
    direction: 'higher',
    min: 0,
    max: 80,
    unit: '/80',
    mcid: 9,
    source:
      'Binkley JM, Stratford PW, Lott SA, Riddle DL. The Lower Extremity Functional Scale (LEFS): Scale development, measurement properties, and clinical application. Physical Therapy 1999;79:371–383',
    verified: true,
    prompt:
      'We are interested in knowing whether you are having any difficulty at all with the activities listed below because of your lower limb problem for which you are currently seeking attention. Please provide an answer for each activity. Today, do you or would you have any difficulty at all with:',
    answer: { kind: 'choice', options: DIFFICULTY_0_4 },
    scoring: { method: 'sum', minAnswered: 16, missing: 'prorate' },
    items: [
      { id: 'q1', text: 'Any of your usual work, housework, or school activities.' },
      { id: 'q2', text: 'Your usual hobbies, recreational or sporting activities.' },
      { id: 'q3', text: 'Getting into or out of the bath.' },
      { id: 'q4', text: 'Walking between rooms.' },
      { id: 'q5', text: 'Putting on your shoes or socks.' },
      { id: 'q6', text: 'Squatting.' },
      { id: 'q7', text: 'Lifting an object, like a bag of groceries from the floor.' },
      { id: 'q8', text: 'Performing light activities around your home.' },
      { id: 'q9', text: 'Performing heavy activities around your home.' },
      { id: 'q10', text: 'Getting into or out of a car.' },
      { id: 'q11', text: 'Walking 2 blocks.' },
      { id: 'q12', text: 'Walking a mile.' },
      { id: 'q13', text: 'Going up or down 10 stairs (about 1 flight of stairs).' },
      { id: 'q14', text: 'Standing for 1 hour.' },
      { id: 'q15', text: 'Sitting for 1 hour.' },
      { id: 'q16', text: 'Running on even ground.' },
      { id: 'q17', text: 'Running on uneven ground.' },
      { id: 'q18', text: 'Making sharp turns while running fast.' },
      { id: 'q19', text: 'Hopping.' },
      { id: 'q20', text: 'Rolling over in bed.' },
    ],
  },
  {
    id: 'spadi',
    short: 'SPADI',
    name: 'Shoulder Pain and Disability Index (SPADI)',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Shoulder'],
    direction: 'lower',
    min: 0,
    max: 100,
    unit: '%',
    mcid: 13,
    source:
      'Roach KE, Budiman-Mak E, Songsiridej N, Lertratanakul Y. Arthritis Care Res 1991;4:143–149; Williams JW Jr, Holleman DR Jr, Simel DL. J Rheumatol 1995;22(4):727–732',
    verified: true,
    prompt: 'Please circle the number that best describes the question being asked.',
    answer: {
      kind: 'range',
      min: 0,
      max: 10,
      minLabel: 'No pain at all / No difficulty',
      maxLabel: 'Worst pain imaginable / So difficult it requires help',
    },
    sections: [
      {
        id: 'pain',
        title: 'Pain scale',
        prompt: 'How severe is your pain?',
        minLabel: 'No pain at all',
        maxLabel: 'Worst pain imaginable',
      },
      {
        id: 'disability',
        title: 'Disability scale',
        prompt: 'How much difficulty do you have?',
        minLabel: 'No difficulty',
        maxLabel: 'So difficult it requires help',
      },
    ],
    scoring: {
      method: 'pooledPercent',
      maxPerItem: 10,
      sections: ['pain', 'disability'],
      minAnsweredPerSection: { pain: 3, disability: 6 },
    },
    items: [
      { id: 'p1', section: 'pain', text: 'At its worst?' },
      { id: 'p2', section: 'pain', text: 'When lying on the involved side?' },
      { id: 'p3', section: 'pain', text: 'Reaching for something on a high shelf?' },
      { id: 'p4', section: 'pain', text: 'Touching the back of your neck?' },
      { id: 'p5', section: 'pain', text: 'Pushing with the involved arm?' },
      { id: 'd1', section: 'disability', text: 'Washing your hair?' },
      { id: 'd2', section: 'disability', text: 'Washing your back?' },
      { id: 'd3', section: 'disability', text: 'Putting on an undershirt or pullover sweater?' },
      { id: 'd4', section: 'disability', text: 'Putting on a shirt that buttons down the front?' },
      { id: 'd5', section: 'disability', text: 'Putting on your pants?' },
      { id: 'd6', section: 'disability', text: 'Placing an object on a high shelf?' },
      { id: 'd7', section: 'disability', text: 'Carrying a heavy object of 10 pounds?' },
      { id: 'd8', section: 'disability', text: 'Removing something from your back pocket?' },
    ],
  },
  {
    id: 'koos-jr',
    short: 'KOOS-JR',
    name: 'KOOS, JR. Knee Survey',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Knee'],
    direction: 'higher',
    min: 0,
    max: 100,
    unit: '',
    mcid: 14,
    source:
      'Lyman S, Lee YY, Franklin PD, Li W, Cross MB, Padgett DE. Knee Injury and Osteoarthritis Outcome Score for Joint Replacement (KOOS, JR.), English version 1.0. Clin Orthop Relat Res 2016;474(6):1461–1471',
    copyright: '©2016 Hospital for Special Surgery',
    verified: true,
    prompt:
      'This survey asks for your view about your knee. This information will help us keep track of how you feel about your knee and how well you are able to do your usual activities. Answer every question by ticking the appropriate box, only one box for each question. If you are unsure about how to answer a question, please give the best answer you can.',
    answer: { kind: 'choice', options: NONE_TO_EXTREME_0_4 },
    sections: [
      {
        id: 'stiffness',
        title: 'Stiffness',
        prompt:
          'The following question concerns the amount of joint stiffness you have experienced during the last week in your knee. Stiffness is a sensation of restriction or slowness in the ease with which you move your knee joint.',
      },
      {
        id: 'pain',
        title: 'Pain',
        prompt:
          'What amount of knee pain have you experienced the last week during the following activities?',
      },
      {
        id: 'function',
        title: 'Function, daily living',
        prompt:
          'The following questions concern your physical function. By this we mean your ability to move around and to look after yourself. For each of the following activities please indicate the degree of difficulty you have experienced in the last week due to your knee.',
      },
    ],
    scoring: { method: 'lookup', table: KOOS_JR_INTERVAL_TABLE },
    items: [
      {
        id: 'q1',
        section: 'stiffness',
        text: 'How severe is your knee stiffness after first wakening in the morning?',
      },
      { id: 'q2', section: 'pain', text: 'Twisting/pivoting on your knee' },
      { id: 'q3', section: 'pain', text: 'Straightening knee fully' },
      { id: 'q4', section: 'pain', text: 'Going up or down stairs' },
      { id: 'q5', section: 'pain', text: 'Standing upright' },
      { id: 'q6', section: 'function', text: 'Rising from sitting' },
      { id: 'q7', section: 'function', text: 'Bending to floor/pick up an object' },
    ],
  },
  {
    id: 'hoos-jr',
    short: 'HOOS-JR',
    name: 'HOOS, JR. Hip Survey',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Hip'],
    direction: 'higher',
    min: 0,
    max: 100,
    unit: '',
    mcid: 18,
    source:
      'Lyman S, Lee YY, Franklin PD, Li W, Mayman DJ, Padgett DE. Hip dysfunction and Osteoarthritis Outcome Score for Joint Replacement (HOOS, JR.), English version 1.0. Clin Orthop Relat Res 2016;474(6):1472–1483',
    copyright: '©2016 Hospital for Special Surgery',
    verified: true,
    prompt:
      'This survey asks for your view about your hip. This information will help us keep track of how you feel about your hip and how well you are able to do your usual activities. Answer every question by ticking the appropriate box, only one box for each question. If you are unsure about how to answer a question, please give the best answer you can.',
    answer: { kind: 'choice', options: NONE_TO_EXTREME_0_4 },
    sections: [
      {
        id: 'pain',
        title: 'Pain',
        prompt:
          'What amount of hip pain have you experienced the last week during the following activities?',
      },
      {
        id: 'function',
        title: 'Function, daily living',
        prompt:
          'The following questions concern your physical function. By this we mean your ability to move around and to look after yourself. For each of the following activities please indicate the degree of difficulty you have experienced in the last week due to your hip.',
      },
    ],
    scoring: { method: 'lookup', table: HOOS_JR_INTERVAL_TABLE },
    items: [
      { id: 'q1', section: 'pain', text: 'Going up or down stairs' },
      { id: 'q2', section: 'pain', text: 'Walking on an uneven surface' },
      { id: 'q3', section: 'function', text: 'Rising from sitting' },
      { id: 'q4', section: 'function', text: 'Bending to floor/pick up an object' },
      {
        id: 'q5',
        section: 'function',
        text: 'Lying in bed (turning over, maintaining hip position)',
      },
      { id: 'q6', section: 'function', text: 'Sitting' },
    ],
  },
  {
    id: 'odi',
    short: 'ODI',
    name: 'Oswestry Disability Index (ODI) Version 2.1A',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Lumbar Spine'],
    direction: 'lower',
    min: 0,
    max: 100,
    unit: '%',
    mcid: 10,
    source:
      'Fairbank JCT, Pynsent PB. The Oswestry Disability Index. Spine 2000;25(22):2940–2952 (Version 2.1A)',
    copyright: 'ODI © Jeremy Fairbank, 1980. All Rights Reserved.',
    verified: true,
    prompt:
      'This questionnaire is designed to give us information as to how your back (or leg) trouble affects your ability to manage in everyday life. Please answer every section. Mark one box only in each section that most closely describes you today.',
    scoring: { method: 'percentOfMax', minAnswered: 9, maxPerItem: 5 },
    items: [
      {
        id: 's1',
        text: 'Section 1: Pain Intensity',
        options: [
          { value: 0, label: 'I have no pain at the moment' },
          { value: 1, label: 'The pain is very mild at the moment' },
          { value: 2, label: 'The pain is moderate at the moment' },
          { value: 3, label: 'The pain is fairly severe at the moment' },
          { value: 4, label: 'The pain is very severe at the moment' },
          { value: 5, label: 'The pain is the worst imaginable at the moment' },
        ],
      },
      {
        id: 's2',
        text: 'Section 2: Personal Care (washing, dressing etc.)',
        options: [
          { value: 0, label: 'I can look after myself without causing extra pain' },
          { value: 1, label: 'I can look after myself but it causes extra pain' },
          { value: 2, label: 'It is painful to look after myself and I’m slower and careful' },
          { value: 3, label: 'I need some help but manage most of my personal care' },
          { value: 4, label: 'I need help every day in most aspects of self-care' },
          { value: 5, label: 'I do not get dressed, I wash with difficulty and stay in bed' },
        ],
      },
      {
        id: 's3',
        text: 'Section 3: Lifting',
        options: [
          { value: 0, label: 'I can lift heavy weights without extra pain' },
          { value: 1, label: 'I can lift heavy weights but it gives extra pain' },
          {
            value: 2,
            label:
              'Pain prevents me from lifting heavy weights off the floor, but can when placed on a table',
          },
          {
            value: 3,
            label: 'Pain prevents me from lifting heavy weights, but can manage medium weights',
          },
          { value: 4, label: 'I can lift very light weights' },
          { value: 5, label: 'I cannot lift or carry anything at all' },
        ],
      },
      {
        id: 's4',
        text: 'Section 4: Walking',
        options: [
          { value: 0, label: 'Pain does not prevent me from walking any distance' },
          { value: 1, label: 'Pain prevents me from walking more than 1 mile' },
          { value: 2, label: 'Pain prevents me from walking more than ½ mile' },
          { value: 3, label: 'Pain prevents me from walking more than 100 yards' },
          { value: 4, label: 'I can only walk using a stick or crutches' },
          { value: 5, label: 'I am in bed most of the time' },
        ],
      },
      {
        id: 's5',
        text: 'Section 5: Sitting',
        options: [
          { value: 0, label: 'I can sit in any chair as long as I like' },
          { value: 1, label: 'I can only sit in my favorite chair as long as I like' },
          { value: 2, label: 'Pain prevents me from sitting more than 1 hour' },
          { value: 3, label: 'Pain prevents me from sitting more than ½ hour' },
          { value: 4, label: 'Pain prevents me from sitting more than 10 mins' },
          { value: 5, label: 'Pain prevents me from sitting at all' },
        ],
      },
      {
        id: 's6',
        text: 'Section 6: Standing',
        options: [
          { value: 0, label: 'I can stand as long as I want without extra pain' },
          { value: 1, label: 'I can stand as long as I want but it gives me extra pain' },
          { value: 2, label: 'Pain prevents me from standing for more than 1 hour' },
          { value: 3, label: 'Pain prevents me from standing for more than ½ hour' },
          { value: 4, label: 'Pain prevents me from standing for more than 10 mins' },
          { value: 5, label: 'Pain prevents me from standing at all' },
        ],
      },
      {
        id: 's7',
        text: 'Section 7: Sleeping',
        options: [
          { value: 0, label: 'My sleep is never disturbed by pain' },
          { value: 1, label: 'My sleep is occasionally disturbed by pain' },
          { value: 2, label: 'Because of my pain I have less than 6 hours of sleep' },
          { value: 3, label: 'Because of my pain I have less than 4 hours of sleep' },
          { value: 4, label: 'Because of my pain I have less than 2 hours of sleep' },
          { value: 5, label: 'Pain prevents me from sleeping at all' },
        ],
      },
      {
        id: 's8',
        text: 'Section 8: Sex Life (if applicable)',
        options: [
          { value: 0, label: 'My sex life is normal and causes no extra pain' },
          { value: 1, label: 'My sex life is normal but causes some extra pain' },
          { value: 2, label: 'My sex life is nearly normal but is very painful' },
          { value: 3, label: 'My sex life is severely restricted by pain' },
          { value: 4, label: 'My sex life is nearly absent because of pain' },
          { value: 5, label: 'Pain prevents any sex life at all' },
        ],
      },
      {
        id: 's9',
        text: 'Section 9: Social Life',
        options: [
          { value: 0, label: 'My social life is normal and gives me no extra pain' },
          { value: 1, label: 'My social life is normal but increases the degree of pain' },
          { value: 2, label: 'Pain has no significant effect on my social life besides sports' },
          { value: 3, label: 'Pain has restricted my social life and I do not go out as often' },
          { value: 4, label: 'Pain has restricted my social life to my home' },
          { value: 5, label: 'I have no social life because of pain' },
        ],
      },
      {
        id: 's10',
        text: 'Section 10: Travelling',
        options: [
          { value: 0, label: 'I can travel anywhere without pain' },
          { value: 1, label: 'I can travel anywhere but it gives me extra pain' },
          { value: 2, label: 'Pain is bad but I manage journeys over 2 hours' },
          { value: 3, label: 'Pain restricts me to journeys of less than 1 hour' },
          { value: 4, label: 'Pain restricts me to journeys of less than ½ hour' },
          { value: 5, label: 'Pain prevents me from travelling except to receive treatment' },
        ],
      },
    ],
  },
  {
    id: 'ndi',
    short: 'NDI',
    name: 'Neck Disability Index',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Cervical Spine'],
    direction: 'lower',
    min: 0,
    max: 100,
    unit: '%',
    mcid: 10,
    source:
      'Vernon H, Mior S. The Neck Disability Index: A study of reliability and validity. Journal of Manipulative and Physiological Therapeutics 1991;14:409–415',
    verified: true,
    prompt:
      'This questionnaire has been designed to give us information as to how your neck pain has affected your ability to manage in everyday life. Please answer every section and mark in each section only the one box that applies to you. We realise you may consider that two or more statements in any one section relate to you, but please just mark the box that most closely describes your problem.',
    scoring: { method: 'percentOfMax', minAnswered: 9, maxPerItem: 5 },
    items: [
      {
        id: 's1',
        text: 'Section 1: Pain Intensity',
        options: [
          { value: 0, label: 'I have no pain at the moment' },
          { value: 1, label: 'The pain is very mild at the moment' },
          { value: 2, label: 'The pain is moderate at the moment' },
          { value: 3, label: 'The pain is fairly severe at the moment' },
          { value: 4, label: 'The pain is very severe at the moment' },
          { value: 5, label: 'The pain is the worst imaginable at the moment' },
        ],
      },
      {
        id: 's2',
        text: 'Section 2: Personal Care (Washing, Dressing, etc.)',
        options: [
          { value: 0, label: 'I can look after myself normally without causing extra pain' },
          { value: 1, label: 'I can look after myself normally but it causes extra pain' },
          { value: 2, label: 'It is painful to look after myself and I am slow and careful' },
          { value: 3, label: 'I need some help but can manage most of my personal care' },
          { value: 4, label: 'I need help every day in most aspects of self care' },
          { value: 5, label: 'I do not get dressed, I wash with difficulty and stay in bed' },
        ],
      },
      {
        id: 's3',
        text: 'Section 3: Lifting',
        options: [
          { value: 0, label: 'I can lift heavy weights without extra pain' },
          { value: 1, label: 'I can lift heavy weights but it gives extra pain' },
          {
            value: 2,
            label:
              'Pain prevents me lifting heavy weights off the floor, but I can manage if they are conveniently placed, for example on a table',
          },
          {
            value: 3,
            label:
              'Pain prevents me from lifting heavy weights but I can manage light to medium weights if they are conveniently positioned',
          },
          { value: 4, label: 'I can only lift very light weights' },
          { value: 5, label: 'I cannot lift or carry anything' },
        ],
      },
      {
        id: 's4',
        text: 'Section 4: Reading',
        options: [
          { value: 0, label: 'I can read as much as I want to with no pain in my neck' },
          { value: 1, label: 'I can read as much as I want to with slight pain in my neck' },
          { value: 2, label: 'I can read as much as I want with moderate pain in my neck' },
          { value: 3, label: 'I can’t read as much as I want because of moderate pain in my neck' },
          { value: 4, label: 'I can hardly read at all because of severe pain in my neck' },
          { value: 5, label: 'I cannot read at all' },
        ],
      },
      {
        id: 's5',
        text: 'Section 5: Headaches',
        options: [
          { value: 0, label: 'I have no headaches at all' },
          { value: 1, label: 'I have slight headaches, which come infrequently' },
          { value: 2, label: 'I have moderate headaches, which come infrequently' },
          { value: 3, label: 'I have moderate headaches, which come frequently' },
          { value: 4, label: 'I have severe headaches, which come frequently' },
          { value: 5, label: 'I have headaches almost all the time' },
        ],
      },
      {
        id: 's6',
        text: 'Section 6: Concentration',
        options: [
          { value: 0, label: 'I can concentrate fully when I want to with no difficulty' },
          { value: 1, label: 'I can concentrate fully when I want to with slight difficulty' },
          { value: 2, label: 'I have a fair degree of difficulty in concentrating when I want to' },
          { value: 3, label: 'I have a lot of difficulty in concentrating when I want to' },
          { value: 4, label: 'I have a great deal of difficulty in concentrating when I want to' },
          { value: 5, label: 'I cannot concentrate at all' },
        ],
      },
      {
        id: 's7',
        text: 'Section 7: Work',
        options: [
          { value: 0, label: 'I can do as much work as I want to' },
          { value: 1, label: 'I can only do my usual work, but no more' },
          { value: 2, label: 'I can do most of my usual work, but no more' },
          { value: 3, label: 'I cannot do my usual work' },
          { value: 4, label: 'I can hardly do any work at all' },
          { value: 5, label: 'I can’t do any work at all' },
        ],
      },
      {
        id: 's8',
        text: 'Section 8: Driving',
        options: [
          { value: 0, label: 'I can drive my car without any neck pain' },
          { value: 1, label: 'I can drive my car as long as I want with slight pain in my neck' },
          { value: 2, label: 'I can drive my car as long as I want with moderate pain in my neck' },
          {
            value: 3,
            label: 'I can’t drive my car as long as I want because of moderate pain in my neck',
          },
          { value: 4, label: 'I can hardly drive at all because of severe pain in my neck' },
          { value: 5, label: 'I can’t drive my car at all' },
        ],
      },
      {
        id: 's9',
        text: 'Section 9: Sleeping',
        options: [
          { value: 0, label: 'I have no trouble sleeping' },
          { value: 1, label: 'My sleep is slightly disturbed (less than 1 hr sleepless)' },
          { value: 2, label: 'My sleep is mildly disturbed (1-2 hrs sleepless)' },
          { value: 3, label: 'My sleep is moderately disturbed (2-3 hrs sleepless)' },
          { value: 4, label: 'My sleep is greatly disturbed (3-5 hrs sleepless)' },
          { value: 5, label: 'My sleep is completely disturbed (5-7 hrs sleepless)' },
        ],
      },
      {
        id: 's10',
        text: 'Section 10: Recreation',
        options: [
          {
            value: 0,
            label: 'I am able to engage in all my recreation activities with no neck pain at all',
          },
          {
            value: 1,
            label: 'I am able to engage in all my recreation activities, with some pain in my neck',
          },
          {
            value: 2,
            label:
              'I am able to engage in most, but not all of my usual recreation activities because of pain in my neck',
          },
          {
            value: 3,
            label:
              'I am able to engage in a few of my usual recreation activities because of pain in my neck',
          },
          {
            value: 4,
            label: 'I can hardly do any recreation activities because of pain in my neck',
          },
          { value: 5, label: 'I can’t do any recreation activities at all' },
        ],
      },
    ],
  },
  {
    id: 'rmdq',
    short: 'RMDQ',
    name: 'Roland-Morris Disability Questionnaire',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Lumbar Spine'],
    direction: 'lower',
    min: 0,
    max: 24,
    unit: '/24',
    mcid: 4,
    source:
      'Roland MO, Morris RW. A study of the natural history of back pain. Part 1: Development of a reliable and sensitive measure of disability in low back pain. Spine 1983;8:141–144',
    verified: true,
    prompt:
      'As you read the list, think of yourself today. When you read a sentence that describes you today, put a tick against it. If the sentence does not describe you, then leave the space blank and go on to the next one. Remember, only tick the sentence if you are sure it describes you today.',
    answer: { kind: 'yesno' },
    scoring: { method: 'countYes' },
    items: [
      { id: 'q1', text: 'I stay at home most of the time because of my back.' },
      { id: 'q2', text: 'I change position frequently to try and get my back comfortable.' },
      { id: 'q3', text: 'I walk more slowly than usual because of my back.' },
      {
        id: 'q4',
        text: 'Because of my back I am not doing any of the jobs that I usually do around the house.',
      },
      { id: 'q5', text: 'Because of my back, I use a handrail to get upstairs.' },
      { id: 'q6', text: 'Because of my back, I lie down to rest more often.' },
      {
        id: 'q7',
        text: 'Because of my back, I have to hold on to something to get out of an easy chair.',
      },
      { id: 'q8', text: 'Because of my back, I try to get other people to do things for me.' },
      { id: 'q9', text: 'I get dressed more slowly than usual because of my back.' },
      { id: 'q10', text: 'I only stand for short periods of time because of my back.' },
      { id: 'q11', text: 'Because of my back, I try not to bend or kneel down.' },
      { id: 'q12', text: 'I find it difficult to get out of a chair because of my back.' },
      { id: 'q13', text: 'My back is painful almost all the time.' },
      { id: 'q14', text: 'I find it difficult to turn over in bed because of my back.' },
      { id: 'q15', text: 'My appetite is not very good because of my back pain.' },
      {
        id: 'q16',
        text: 'I have trouble putting on my socks (or stockings) because of the pain in my back.',
      },
      { id: 'q17', text: 'I only walk short distances because of my back.' },
      { id: 'q18', text: 'I sleep less well because of my back.' },
      { id: 'q19', text: 'Because of my back pain, I get dressed with help from someone else.' },
      { id: 'q20', text: 'I sit down for most of the day because of my back.' },
      { id: 'q21', text: 'I avoid heavy jobs around the house because of my back.' },
      {
        id: 'q22',
        text: 'Because of my back pain, I am more irritable and bad tempered with people than usual.',
      },
      { id: 'q23', text: 'Because of my back, I go upstairs more slowly than usual.' },
      { id: 'q24', text: 'I stay in bed most of the time because of my back.' },
    ],
  },
  {
    id: 'quickdash',
    short: 'QuickDASH',
    name: 'QuickDASH Outcome Measure',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Shoulder', 'Elbow', 'Wrist / Hand'],
    direction: 'lower',
    min: 0,
    max: 100,
    unit: '',
    mcid: 11,
    source:
      'Beaton DE, Wright JG, Katz JN; Upper Extremity Collaborative Group. J Bone Joint Surg Am 2005;87(5):1038–1046 (British English translation: Hammond A, Prior Y, Tyson S)',
    copyright: '© Institute for Work & Health 2006. All rights reserved.',
    verified: true,
    prompt:
      'This questionnaire asks about your symptoms as well as your ability to do certain activities. Please answer every question, based on your condition in the last week. If you did not do an activity in the last week, please give your best guess which response would be most accurate. It doesn’t matter which hand or arm you use to do the activity; please answer based on your ability regardless of how you do the task.',
    sections: [
      {
        id: 'ability',
        title: 'Please rate your ability to do the following activities in the last week.',
      },
      {
        id: 'symptoms',
        title: 'Please rate the severity of the following symptoms in the last week.',
      },
    ],
    scoring: { method: 'meanScaled', minAnswered: 10, subtract: 1, multiply: 25 },
    items: [
      { id: 'q1', section: 'ability', text: 'Open a tight or new jar', options: QD_DIFFICULTY_1_5 },
      {
        id: 'q2',
        section: 'ability',
        text: 'Do heavy household jobs (e.g. wash windows, clean floors)',
        options: QD_DIFFICULTY_1_5,
      },
      {
        id: 'q3',
        section: 'ability',
        text: 'Carry a shopping bag or briefcase',
        options: QD_DIFFICULTY_1_5,
      },
      { id: 'q4', section: 'ability', text: 'Wash your back', options: QD_DIFFICULTY_1_5 },
      { id: 'q5', section: 'ability', text: 'Use a knife to cut food', options: QD_DIFFICULTY_1_5 },
      {
        id: 'q6',
        section: 'ability',
        text: 'Recreational activities which require you to take some force or impact through your arm, shoulder or hand (e.g. golf, hammering, tennis etc)',
        options: QD_DIFFICULTY_1_5,
      },
      {
        id: 'q7',
        section: 'ability',
        text: 'During the past week, to what extent has your arm, shoulder or hand problem interfered with your normal social activities with family, friends, neighbours or groups?',
        options: QD_INTERFERENCE_1_5,
      },
      {
        id: 'q8',
        section: 'ability',
        text: 'During the past week, were you limited in your work or other regular daily activities as a result of your arm, shoulder or hand problem?',
        options: QD_LIMITED_1_5,
      },
      {
        id: 'q9',
        section: 'symptoms',
        text: 'Arm, shoulder or hand pain',
        options: QD_SEVERITY_1_5,
      },
      {
        id: 'q10',
        section: 'symptoms',
        text: 'Tingling (pins and needles) in your arm, shoulder or hand',
        options: QD_SEVERITY_1_5,
      },
      {
        id: 'q11',
        section: 'symptoms',
        text: 'During the past week, how much difficulty have you had sleeping because of the pain in your arm, shoulder or hand?',
        options: QD_SLEEP_1_5,
      },
    ],
  },
  {
    id: 'prtee',
    short: 'PRTEE',
    name: 'Patient-Rated Tennis Elbow Evaluation',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Elbow'],
    direction: 'lower',
    min: 0,
    max: 100,
    unit: '',
    mcid: 11,
    source:
      'MacDermid JC. Update: The Patient-rated Forearm Evaluation Questionnaire is now the Patient-rated Tennis Elbow Evaluation. Journal of Hand Therapy 2005;18(4):407–410',
    verified: true,
    prompt:
      'The questions below will help us understand the amount of difficulty you have had with your arm in the past week. You will be describing your average arm symptoms over the past week on a scale 0-10. Please provide an answer for all questions. If you did not perform an activity because of pain or because you were unable, then you should circle a "10". If you are unsure please estimate to the best of your ability. Only leave items blank if you never perform that activity.',
    answer: {
      kind: 'range',
      min: 0,
      max: 10,
      minLabel: 'No Pain / No Difficulty',
      maxLabel: 'Worst Imaginable / Unable To Do',
    },
    sections: [
      {
        id: 'pain',
        title: '1. Pain in your affected arm',
        prompt:
          'Rate the average amount of pain in your arm over the past week by circling the number that best describes your pain on a scale from 0-10. A zero (0) means that you did not have any pain and a ten (10) means that you had the worst pain imaginable.',
        minLabel: 'No Pain',
        maxLabel: 'Worst Imaginable',
      },
      {
        id: 'function',
        title: '2. Functional disability',
        prompt:
          'A. SPECIFIC ACTIVITIES: Rate the amount of difficulty you experienced performing each of the tasks listed below, over the past week, by circling the number that best describes your difficulty on a scale of 0-10. A zero (0) means you did not experience any difficulty and a ten (10) means it was so difficult you were unable to do it at all. B. USUAL ACTIVITIES (the last four items): Rate the amount of difficulty you experienced performing your usual activities in each of the areas listed below, over the past week, by circling the number that best describes your difficulty on a scale of 0-10. By "usual activities", we mean the activities that you performed before you started having a problem with your arm. A zero (0) means you did not experience any difficulty and a ten (10) means it was so difficult you were unable to do any of your usual activities.',
        minLabel: 'No Difficulty',
        maxLabel: 'Unable To Do',
      },
    ],
    scoring: {
      method: 'weightedSections',
      sections: [
        { id: 'pain', weight: 1, minAnswered: 4 },
        { id: 'function', weight: 0.5, minAnswered: 8 },
      ],
    },
    items: [
      { id: 'p1', section: 'pain', text: 'When you are at rest' },
      { id: 'p2', section: 'pain', text: 'When doing a task with repeated arm movement' },
      { id: 'p3', section: 'pain', text: 'When carrying a plastic bag of groceries' },
      { id: 'p4', section: 'pain', text: 'When your pain was at its least' },
      { id: 'p5', section: 'pain', text: 'When your pain was at its worst' },
      { id: 'f1', section: 'function', text: 'Turn a doorknob or key' },
      { id: 'f2', section: 'function', text: 'Carry a grocery bag or briefcase by the handle' },
      {
        id: 'f3',
        section: 'function',
        text: 'Lift a full coffee cup or glass of milk to your mouth',
      },
      { id: 'f4', section: 'function', text: 'Open a jar' },
      { id: 'f5', section: 'function', text: 'Pull up pants' },
      { id: 'f6', section: 'function', text: 'Wring out a washcloth or wet towel' },
      { id: 'f7', section: 'function', text: 'Personal activities (dressing, washing)' },
      { id: 'f8', section: 'function', text: 'Household work (cleaning, maintenance)' },
      { id: 'f9', section: 'function', text: 'Work (your job or everyday work)' },
      { id: 'f10', section: 'function', text: 'Recreational or sporting activities' },
    ],
  },
  {
    id: 'oks',
    short: 'OKS',
    name: 'Oxford Knee Score',
    kind: 'questionnaire',
    lens: 'msk',
    regions: ['Knee'],
    direction: 'higher',
    min: 0,
    max: 48,
    unit: '/48',
    mcid: 5,
    source:
      'Dawson J, Fitzpatrick R, Murray D, Carr A. Questionnaire on the perceptions of patients about total knee replacement. J Bone Joint Surg Br 1998;80(1):63–69',
    verified: true,
    prompt: 'During the past 4 weeks:',
    scoring: { method: 'sum', minAnswered: 10, missing: 'mean' },
    items: [
      {
        id: 'q1',
        text: 'How would you describe the pain you usually had from your knee?',
        options: [
          { value: 4, label: 'None' },
          { value: 3, label: 'Very mild' },
          { value: 2, label: 'Mild' },
          { value: 1, label: 'Moderate' },
          { value: 0, label: 'Severe' },
        ],
      },
      {
        id: 'q2',
        text: 'Have you had trouble with washing and drying yourself (all over) because of your knee?',
        options: OKS_TROUBLE_4_0,
      },
      {
        id: 'q3',
        text: 'Have you had trouble getting in and out of a car or using public transport because of your knee?',
        options: OKS_TROUBLE_4_0,
      },
      {
        id: 'q4',
        text: 'For how long have you been able to walk before pain from your knee becomes severe?',
        options: [
          { value: 4, label: 'No pain/more than 30 minutes' },
          { value: 3, label: '16 to 30 minutes' },
          { value: 2, label: '5 to 15 minutes' },
          { value: 1, label: 'Around the house only' },
          { value: 0, label: 'Not at all – pain severe on walking' },
        ],
      },
      {
        id: 'q5',
        text: 'After a meal (sat at a table), how painful has it been for you to stand up from a chair because of your knee?',
        options: [
          { value: 4, label: 'Not at all painful' },
          { value: 3, label: 'Slightly painful' },
          { value: 2, label: 'Moderately painful' },
          { value: 1, label: 'Very painful' },
          { value: 0, label: 'Unbearable' },
        ],
      },
      {
        id: 'q6',
        text: 'Have you been limping when walking, because of your knee?',
        options: [
          { value: 4, label: 'Rarely, never' },
          { value: 3, label: 'Sometimes, or just at first' },
          { value: 2, label: 'Often, not just at first' },
          { value: 1, label: 'Most of the time' },
          { value: 0, label: 'All of the time' },
        ],
      },
      {
        id: 'q7',
        text: 'Could you kneel down and get up again afterwards?',
        options: OKS_EASILY_4_0,
      },
      {
        id: 'q8',
        text: 'How much has pain from your knee interfered with your usual work (including housework)?',
        options: [
          { value: 4, label: 'Not at all' },
          { value: 3, label: 'A little bit' },
          { value: 2, label: 'Moderately' },
          { value: 1, label: 'Greatly' },
          { value: 0, label: 'Totally' },
        ],
      },
      {
        id: 'q9',
        text: 'Have you been troubled by pain from your knee in bed at night?',
        options: [
          { value: 4, label: 'No nights' },
          { value: 3, label: 'Only 1 or 2 nights' },
          { value: 2, label: 'Some nights' },
          { value: 1, label: 'Most nights' },
          { value: 0, label: 'Every night' },
        ],
      },
      {
        id: 'q10',
        text: 'Have you felt that your knee might suddenly ‘give way’ or let you down?',
        options: [
          { value: 4, label: 'Rarely/never' },
          { value: 3, label: 'Sometimes, or just at first' },
          { value: 2, label: 'Often, not just at first' },
          { value: 1, label: 'Most of the time' },
          { value: 0, label: 'All of the time' },
        ],
      },
      {
        id: 'q11',
        text: 'Could you do the household shopping on your own?',
        options: OKS_EASILY_4_0,
      },
      {
        id: 'q12',
        text: 'Could you walk down one flight of stairs?',
        options: OKS_EASILY_4_0,
      },
    ],
  },
];
