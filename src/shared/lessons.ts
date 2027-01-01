// Every lesson and example scene. Script samples are written in Fountain and shown in real formatting.
import { Block, block, isBlank, parseCue, parseHeading, textOf } from './script';
import { parseFountain } from './fountain';
import { LONG, findHints, rows } from './hints';

export const SECTIONS = ['Format basics', 'Writing scenes', 'Dialogue', 'Structure', 'Common mistakes', 'Professional touches', 'Co-writing'] as const;
export interface Check { label: string; ok: (b: Block[]) => boolean }
export interface Lesson {
  id: string; section: (typeof SECTIONS)[number]; title: string; text: string[];
  bad: string; good: string; why: string;
  task: string; checks: Check[];
  /** Practice starts from the "not quite" example, to be fixed, instead of an empty page. */
  fix?: boolean;
}
export const sample = (s: string): Block[] => parseFountain(s.trim()).blocks;
export const practiceStart = (l: Lesson): Block[] => (l.fix ? sample(l.bad) : [block('scene')]);

// ---------- format checks: shape only, never taste ----------
const real = (b: Block[]) => b.filter(x => !isBlank(x.el, textOf(x)));
const of = (b: Block[], el: Block['el']) => real(b).filter(x => x.el === el);
const heads = (b: Block[]) => of(b, 'scene').map(x => parseHeading(textOf(x)));
const spoken = (b: Block[]) => real(b).filter((x, i, a) => x.el === 'character' && (a[i + 1]?.el === 'dialogue' || (a[i + 1]?.el === 'paren' && a[i + 2]?.el === 'dialogue')));
const inOrOut: Check = { label: 'The heading starts with INT. or EXT.', ok: b => heads(b).length > 0 && heads(b).every(h => !!h.place) };
const place: Check = { label: 'The heading names a place', ok: b => heads(b).length > 0 && heads(b).every(h => !!h.location) };
const time: Check = { label: 'The heading ends with a time of day', ok: b => heads(b).length > 0 && heads(b).every(h => !!h.time) };
const heading: Check = { label: 'A full scene heading', ok: b => [inOrOut, place, time].every(c => c.ok(b)) };
const headings = (n: number): Check => ({ label: `${n} full scene headings`, ok: b => heads(b).length >= n && heading.ok(b) });
const action: Check = { label: 'At least one action line', ok: b => of(b, 'action').length > 0 };
const actions = (n: number): Check => ({ label: `At least ${n} action lines`, ok: b => of(b, 'action').length >= n });
const short: Check = { label: `Every action block is ${LONG} lines or fewer`, ok: b => of(b, 'action').length > 0 && of(b, 'action').every(x => rows(x) <= LONG) };
const speaks = (n: number): Check => ({ label: n === 1 ? 'Someone speaks, with their name above' : `${n} speeches, each with a name above`, ok: b => spoken(b).length >= n && !findHints(b).some(h => h.kind === 'no-name' || h.kind === 'silent-name') });
const people = (n: number): Check => ({ label: `${n} different people speak`, ok: b => new Set(spoken(b).map(x => parseCue(textOf(x)).name)).size === n });
const aside: Check = { label: 'A parenthetical between a name and a line', ok: b => real(b).some((x, i, a) => x.el === 'paren' && a[i - 1]?.el === 'character' && a[i + 1]?.el === 'dialogue') };
const fewAsides: Check = { label: 'One parenthetical at most', ok: b => real(b).length > 0 && of(b, 'paren').length <= 1 };
const ext = (e: string): Check => ({ label: `A name marked ${e}`, ok: b => spoken(b).some(x => parseCue(textOf(x)).ext.includes(e)) });
const cut: Check = { label: 'A transition on its own line', ok: b => of(b, 'transition').some(x => /[:.]$/.test(textOf(x).trim())) };
const caps: Check = { label: 'A new name in CAPITALS in an action line', ok: b => of(b, 'action').some(x => /\p{Lu}{2,}/u.test(textOf(x))) };
const noBrackets: Check = { label: 'No bracketed comments left in the script', ok: b => real(b).length > 0 && !real(b).some(x => /[[\]]|\?\?/.test(textOf(x))) };

const actionHas = (label: string, re: RegExp): Check => ({ label, ok: b => of(b, 'action').some(x => re.test(textOf(x))) });
const says = (label: string, re: RegExp): Check => ({ label, ok: b => of(b, 'dialogue').some(x => re.test(textOf(x))) });
const opens: Check = { label: 'FADE IN: is the very first line', ok: b => real(b)[0]?.el === 'transition' && /^FADE IN:/i.test(textOf(real(b)[0]).trim()) };
const closes: Check = { label: 'It ends on FADE OUT.', ok: b => { const l = real(b).at(-1); return l?.el === 'transition' && /^FADE OUT\.?$/i.test(textOf(l).trim()); } };
const contd: Check = { label: "The second name is marked (CONT'D)", ok: b => /\(\s*cont['’]?d\s*\)/i.test(textOf(spoken(b)[1] ?? block('action'))) };

export const LESSONS: Lesson[] = [
  // ---------- Format basics ----------
  { id: 'scene-headings', section: 'Format basics', title: 'Scene headings',
    text: ['Every time the place or the time changes, a new scene starts. Its heading answers three questions in one line: inside or outside, where, and when.', 'INT. means interior, so inside. EXT. means exterior, so outside. Then comes the place, a dash, and the time of day.'],
    bad: '!We are in a garage and it is late at night.\n\nTools hang on the wall.', good: 'INT. GARAGE - NIGHT\n\nTools hang on the wall.',
    why: 'Anyone planning the shoot can see at a glance what they need: an indoor set, a garage, night.',
    task: 'Write a heading for any place you like. Typing something like “ext. beach day” and pressing Enter works too.', checks: [inOrOut, place, time] },
  { id: 'action-lines', section: 'Format basics', title: 'Action lines',
    text: ['Action is everything we see and hear that is not someone talking. It runs the full width of the page.', 'It is written in the present tense, as if it is happening right now in front of us.'],
    bad: 'INT. BAKERY - MORNING\n\nTom was carrying a tray of rolls and he had dropped it when the bell rang.', good: 'INT. BAKERY - MORNING\n\nTom carries a tray of rolls.\n\nThe bell RINGS. He drops the lot.',
    why: 'Present tense puts us in the room. Two short lines give the drop its own beat.',
    task: 'Write a heading, then two things we see happen.', checks: [heading, actions(2)] },
  { id: 'names-and-dialogue', section: 'Format basics', title: 'Names and dialogue',
    text: ['When someone talks, their name goes on its own line in capitals. What they say goes right underneath, in a narrow column.', 'You do not need quote marks or “he says”. The layout already tells us.'],
    bad: 'INT. BUS - DAY\n\n!“Is this seat taken?” asks Priya. Leo says, “Only by my bag.”', good: 'INT. BUS - DAY\n\nPRIYA\nIs this seat taken?\n\nLEO\nOnly by my bag.',
    why: 'Actors can find their lines instantly, and the page shows how quick the exchange is.',
    task: 'Give two people one line each. Try typing a name, a colon, then what they say.', checks: [speaks(2), people(2)] },
  { id: 'parentheticals', section: 'Format basics', title: 'Parentheticals',
    text: ['A parenthetical is a tiny note between a name and a line. It says how the line is said, or who it is said to.', 'It is most useful when the words alone could be read the wrong way.'],
    bad: 'INT. OFFICE - DAY\n\nMAYA\n(she smiles, but it is not a real smile, and she is thinking about yesterday)\nGreat work.', good: 'INT. OFFICE - DAY\n\nMAYA\n(flatly)\nGreat work.',
    why: 'One word turns a compliment into the opposite. The actor can do the rest.',
    task: 'Write a line that could be taken two ways, and add a short parenthetical.', checks: [speaks(1), aside] },
  { id: 'voices', section: 'Format basics', title: 'Voices we cannot see',
    text: ['Sometimes we hear someone who is not in the picture. Two short labels after the name say which kind.', 'O.S. is off screen: they are nearby, like in the next room. V.O. is voice over: they are not in the scene at all, like a narrator or a phone call.'],
    bad: 'INT. HALLWAY - NIGHT\n\nSam stops at a closed door.\n\nDAD\nYou are up late.', good: 'INT. HALLWAY - NIGHT\n\nSam stops at a closed door.\n\nDAD (O.S.)\nYou are up late.',
    why: 'Without O.S. we would picture Dad standing in the hallway.',
    task: 'Have someone speak from another room. The O.S. button appears when you are on their line.', checks: [heading, ext('O.S.')] },
  { id: 'transitions', section: 'Format basics', title: 'Transitions',
    text: ['A transition says how one scene becomes the next. It sits on the right side of the page.', 'A plain cut is assumed between scenes, so most scripts use very few. Many writers save them for a moment with a jolt or a joke.'],
    bad: 'INT. CAR - DAY\n\nLena grips the wheel.\n\nLENA\nI am a very calm driver.\n\n!Then we cut to a ditch.', good: 'INT. CAR - DAY\n\nLena grips the wheel.\n\nLENA\nI am a very calm driver.\n\nSMASH CUT TO:\n\nEXT. DITCH - DAY\n\nThe car, upside down.',
    why: 'The hard cut lands the joke, and the new heading tells us where we are.',
    task: 'Write two scenes with a transition between them.', checks: [headings(2), cut] },
  { id: 'open-and-close', section: 'Format basics', title: 'Fade in, fade out',
    text: ['Many scripts open with FADE IN: at the left edge, before the first scene heading. The last line is often FADE OUT. on the right.', 'Both are a tradition more than a requirement. Plenty of scripts simply start on the first heading.'],
    bad: '!The movie begins and we slowly see a harbour in the morning.\n\nBoats knock together.', good: 'FADE IN:\n\nEXT. HARBOUR - MORNING\n\nBoats knock together.\n\nFADE OUT.',
    why: 'Two familiar signposts, and the heading does the describing.',
    task: 'Open with FADE IN, write one tiny scene, and end on FADE OUT. Typing “fade in” and pressing Enter works.', checks: [opens, heading, action, closes] },
  // ---------- Writing scenes ----------
  { id: 'new-scene', section: 'Writing scenes', title: 'When to start a new scene',
    text: ['Ask two questions. Are we somewhere else? Is it a different time? If either answer is yes, start a new scene with a new heading.', 'If someone walks in, or the mood changes, but we are in the same place at the same time, it is still the same scene. Moving straight into the next room is usually a new scene marked CONTINUOUS. Some guides allow a short heading for that, like THE HALLWAY.'],
    bad: 'INT. KITCHEN - NIGHT\n\nAl washes one cup.\n\nThe next morning he is out in the garden, digging.', good: 'INT. KITCHEN - NIGHT\n\nAl washes one cup.\n\nEXT. GARDEN - MORNING\n\nAl digs a hole the size of a cup.',
    why: 'New place, new time, new heading. Now we can see the jump instead of being told about it.',
    task: 'Write a scene, then move to a new place or a new time. Type the new heading on an empty line, or press the Scene button.', checks: [headings(2), actions(2)] },
  { id: 'start-late', section: 'Writing scenes', title: 'Start late, leave early',
    text: ['Scenes often get stronger when they begin after the hellos and end before the goodbyes.', 'One way to try it: write the whole scene, then see how much of the top and bottom you can cut before it stops making sense.'],
    bad: 'INT. FLAT - EVENING\n\nJo knocks. Al opens the door.\n\nJO\nHi.\n\nAL\nHi. Come in. Tea?\n\nJO\nPlease. So, I sold the van.', good: 'INT. FLAT - EVENING\n\nTwo mugs of tea, going cold.\n\nAL\nYou sold the van.\n\nJO\nI sold the van.',
    why: 'We land in the middle of the trouble, and the cold tea tells us we missed the small talk.',
    task: 'Write a few lines of an argument that is already under way.', checks: [heading, action, speaks(2)] },
  { id: 'show-it', section: 'Writing scenes', title: 'Write what we can see',
    text: ['A camera cannot film a thought. If a line of action tells us what someone feels or remembers, consider what they might do instead.', 'Small, odd, specific actions tend to say the most.'],
    bad: 'INT. BEDROOM - DAY\n\nNina misses her brother and wishes she had called him more.', good: 'INT. BEDROOM - DAY\n\nNina finds her brother’s football shirt. She folds it. Unfolds it. Puts it on.',
    why: 'Nobody has said she misses him, and nobody needs to.',
    task: 'Pick a feeling. Show it with two things a person does.', checks: [heading, actions(1), short] },
  { id: 'short-blocks', section: 'Writing scenes', title: 'Keep action short',
    text: ['Big blocks of action slow a reader down. Many writers aim for four lines or fewer in a block.', 'A handy trick is to start a new block each time you imagine a new picture.'],
    bad: 'EXT. FOREST - DAWN\n\nMist hangs between the trees and Rosa walks along the path with a torch that is nearly out of battery. She stops because she has seen a red glove on a branch. She reaches for it, and as she does, she hears a branch snap somewhere behind her, so she turns off the torch and stands completely still and listens.',
    good: 'EXT. FOREST - DAWN\n\nMist between the trees. Rosa follows the path, her torch almost dead.\n\nA red glove hangs on a branch.\n\nShe reaches for it.\n\nSNAP. Somewhere behind her.\n\nShe turns off the torch.',
    why: 'Each block is one picture, and the white space makes us wait.',
    task: 'This block is too long. Put the cursor where a new picture starts and press Enter to split it.', fix: true, checks: [actions(3), short] },
  // ---------- Dialogue ----------
  { id: 'when-to-speak', section: 'Dialogue', title: 'When to let someone speak',
    text: ['Try the scene in your head with the sound off. If we would still understand it, that moment may work better as action.', 'Let people speak when they want something from each other, when they are hiding something, or when the words will surprise us.'],
    bad: 'INT. HOSPITAL ROOM - DAY\n\nDEV\nI brought you flowers because I am sorry I am late.\n\nMUM\nI am cross, but I am pleased to see you.', good: 'INT. HOSPITAL ROOM - DAY\n\nDev holds out petrol station flowers, price still on.\n\nMum checks the clock. Then she makes room on the bed.\n\nMUM\nYou got ripped off.',
    why: 'The flowers say sorry and the space on the bed says it is fine. The one line is there because it is funny.',
    task: 'Tell a small moment mostly in action, and save one line of talk for the end.', checks: [heading, actions(2), speaks(1)] },
  { id: 'say-less', section: 'Dialogue', title: 'Say less',
    text: ['People rarely say exactly what they mean, especially when it matters. Leaving a gap lets the audience lean in and work it out.', 'If a line explains a feeling, see what happens when you take it out.'],
    bad: 'INT. STATION - NIGHT\n\nEVE\nI am sad that you are leaving because I love you.\n\nMARCUS\nI love you as well but I must go.', good: 'INT. STATION - NIGHT\n\nEVE\nYou forgot your scarf.\n\nMARCUS\nIt’s your scarf.\n\nEVE\nI know.',
    why: 'The scarf carries all of it.',
    task: 'Write a short goodbye where nobody says goodbye.', checks: [heading, speaks(3)] },
  { id: 'different-voices', section: 'Dialogue', title: 'Two different voices',
    text: ['Try covering the names in your scene. Can you still tell who is talking?', 'Sentence length helps a lot. One person might talk in long, winding lines and the other in single words.'],
    bad: 'INT. WORKSHOP - DAY\n\nGUS\nThe engine appears to be broken.\n\nBEA\nYes, the engine does appear to be broken.', good: 'INT. WORKSHOP - DAY\n\nGUS\nWell now, she was purring Tuesday, and I said to Carol, I said, that’s a happy engine.\n\nBEA\nIt’s on fire.',
    why: 'You would know which one was Gus with the names gone.',
    task: 'Give a talker and a person of few words one line each.', checks: [speaks(2), people(2)] },
  { id: 'long-speeches', section: 'Dialogue', title: 'Break up long speeches',
    text: ['A long speech can be wonderful, but on the page it can look like a wall. A small action in the middle gives the actor something to play and the reader a breath.', 'After the action, put the name again so we know who is still talking.'],
    bad: 'INT. SHED - DAY\n\nWILF\nYour grandad built this boat for the lake. Never once put it in the water. Said it wasn’t ready. Forty years it wasn’t ready.', good: 'INT. SHED - DAY\n\nWILF\nYour grandad built this boat for the lake. Never once put it in the water.\n\nHe runs a thumb along the hull. Perfect.\n\nWILF\nForty years, it wasn’t ready.',
    why: 'His thumb on the perfect hull tells us the boat has been ready all along.',
    task: 'Break this speech with one action line. Press Enter where you want the pause, then use the buttons to set each line.', fix: true, checks: [actions(1), speaks(2)] },
  { id: 'subtext', section: 'Dialogue', title: 'What they are not saying',
    text: ['People often talk around the thing that matters. What is meant but not said is called subtext, and it gives an actor something to play.', 'One way to find it: write the line where they say exactly what they feel, then cut it and let them talk about something small instead.'],
    bad: 'INT. HALLWAY - MORNING\n\nDAD\nI am sad that you are moving out and I will miss you.\n\nKIT\nI will miss you too.', good: 'INT. HALLWAY - MORNING\n\nKit lifts the last box.\n\nDAD\nYou’ve got the spare key?\n\nKIT\nYou gave me three.\n\nDAD\nTake another.',
    why: 'Nobody says “I will miss you”, and we hear it anyway.',
    task: 'Two people are saying goodbye. Have them talk about an object instead.', checks: [heading, action, speaks(2), people(2)] },
  { id: 'cut-off', section: 'Dialogue', title: 'Cutting in and trailing off',
    text: ['Two dashes at the end of a line show someone being cut off. Three dots show them running out of words by themselves.', 'The difference matters to an actor: one is stopped by somebody else, the other stops alone. A few go a long way.'],
    bad: 'INT. CAR - NIGHT\n\nRAE\nI only wanted to\n\nSOL\nDon’t.', good: 'INT. CAR - NIGHT\n\nRAE\nI only wanted to--\n\nSOL\nDon’t.\n\nRAE\nI just thought...\n\nRain on the roof.',
    why: 'Sol stops her the first time. The second time, she stops herself.',
    task: 'Write one line that gets cut off, and one that trails away.', checks: [heading, says('A line of dialogue that ends in two dashes', /(--|—)\s*$/), says('A line of dialogue that ends in three dots', /(\.\.\.|…)\s*$/)] },
  // ---------- Structure ----------
  { id: 'a-want', section: 'Structure', title: 'Give someone a want',
    text: ['A scene has somewhere to go when a person wants something they could actually get, right now, in this room.', 'Then put something in the way. It does not have to be big.'],
    bad: 'INT. LIBRARY - DAY\n\nOmar sits at a desk. The librarian stamps books. It is a nice day.', good: 'INT. LIBRARY - DAY\n\nOmar slides a book across the desk. It is eleven years late.\n\nOMAR\nIs there a slot I can just drop this in?\n\nLIBRARIAN\nNo.',
    why: 'He wants to slip away. She is the way out and the obstacle.',
    task: 'Write a tiny scene where someone wants a small thing and another person says no.', checks: [heading, action, speaks(2)] },
  { id: 'something-changes', section: 'Structure', title: 'Let something change',
    text: ['A useful question for any scene: what is different at the end? Someone might know more, trust less, or be further from what they want.', 'If nothing has moved, the scene might be ready to join up with another one.'],
    bad: 'INT. KITCHEN - MORNING\n\nMUM\nEat your toast.\n\nKIT\nI am eating it.\n\nMUM\nGood.', good: 'INT. KITCHEN - MORNING\n\nMUM\nEat your toast.\n\nKIT\nWhy are there two suitcases?\n\nMum butters a slice that is already buttered.',
    why: 'It starts as breakfast and ends as something else.',
    task: 'Start with something ordinary. End with one line that changes it.', checks: [heading, action, speaks(1)] },
  { id: 'needs-a-scene', section: 'Structure', title: 'Does it need a scene?',
    text: ['Before you write a scene, try finishing this sentence: “After this, ...”. If you can say what is different, it probably earns its place.', 'If two scenes do the same job, you could join them. If a scene only gets someone from one place to another, you could cut straight to them being there.'],
    bad: 'INT. FLAT - DAY\n\nGrace puts on her coat.\n\nEXT. STREET - DAY\n\nGrace walks to the bank.\n\nINT. BANK - DAY\n\nGrace joins the queue.', good: 'INT. BANK - DAY\n\nGrace, coat buttoned wrong, slides a note under the glass.\n\nThe TELLER reads it. Reads it again.',
    why: 'We skip the walk and lose nothing. The badly buttoned coat tells us she left in a hurry.',
    task: 'Skip the journey. Start a scene at the moment something is about to change.', checks: [heading, action, short] },
  { id: 'three-parts', section: 'Structure', title: 'Beginning, middle, end',
    text: ['One common shape has three parts. Someone’s normal life is knocked over, they struggle to fix it, and it ends in a new kind of normal.', 'Plenty of good stories do it differently. It is a handy map when you feel lost, not a law.'],
    bad: 'INT. SHOP - DAY\n\nA thief robs the shop. Later he is sorry and pays it back.', good: 'INT. SHOP - DAY\n\nDev empties the till into his coat.\n\nEXT. SHOP - NIGHT\n\nThe owner tapes a sign to the door: CLOSED FOR GOOD.\n\nINT. SHOP - MORNING\n\nDev, in an apron, turns the sign around.',
    why: 'Three headings, three pictures: the knock, the cost, the new normal.',
    task: 'Sketch a whole story in three scenes, with one action line in each.', checks: [headings(3), actions(3)] },
  { id: 'plant-and-pay', section: 'Structure', title: 'Plant it, then pay it off',
    text: ['If something saves the day at the end, let us see it early, when it does not seem to matter. Writers call this planting and paying off.', 'A good plant has its own small reason to be there, like a joke or a habit, so we do not notice it being planted.'],
    bad: 'INT. CELLAR - NIGHT\n\nThe door locks behind June. Luckily she has a hairpin and knows how to pick locks.', good: 'INT. KITCHEN - DAY\n\nJune picks the lock on the biscuit tin with a hairpin. Her sister groans.\n\nINT. CELLAR - NIGHT\n\nThe door locks behind June.\n\nShe reaches for her hair.',
    why: 'The biscuit tin was a joke. Now it is the way out, and it feels earned.',
    task: 'Write two scenes. Show something small in the first that matters in the second.', checks: [headings(2), actions(3)] },
  { id: 'ticking-clock', section: 'Structure', title: 'Add a ticking clock',
    text: ['A scene gets tighter when there is a limit: a train leaving, a battery dying, a parent on the stairs.', 'Show the limit once near the start, then let it get closer. It does not need to be a bomb.'],
    bad: 'INT. BEDROOM - NIGHT\n\nNed looks for the letter in the drawers.', good: 'INT. BEDROOM - NIGHT\n\nHeadlights sweep the ceiling. A car door SLAMS.\n\nNed pulls out a drawer. Socks. Another. Receipts.\n\nA key turns downstairs.\n\nHe has the letter. The stairs creak.',
    why: 'The search is the same. Now every drawer costs him something.',
    task: 'Write a scene where time is running out, and bring the limit closer at least once.', checks: [heading, actions(3), short] },
  // ---------- Common mistakes ----------
  { id: 'missing-pieces', section: 'Common mistakes', title: 'Headings with a piece missing',
    text: ['The easiest thing to forget is the time of day. Next is INT. or EXT.', 'If a scene follows straight on from the last one, CONTINUOUS works. If some time has passed in the same place, LATER does.'],
    bad: 'INT. LIGHTHOUSE\n\nThe lamp turns.\n\n.THE ROCKS - NIGHT\n\nWaves.', good: 'INT. LIGHTHOUSE - NIGHT\n\nThe lamp turns.\n\nEXT. THE ROCKS - NIGHT\n\nWaves.',
    why: 'Now both scenes can be planned, lit and found again.',
    task: 'Each heading is missing one piece. Click it and use the pickers in the toolbar, or just type.', fix: true, checks: [inOrOut, place, time] },
  { id: 'camera-words', section: 'Common mistakes', title: 'Leaving the camera out',
    text: ['It is tempting to write “close on” or “pan to”. In a script to be read, those words can pull people out of the story.', 'You can usually steer the eye by choosing what you mention, and when.'],
    bad: 'INT. MUSEUM - NIGHT\n\nWe pan across the room and zoom in to a close up of a glass case that is empty.', good: 'INT. MUSEUM - NIGHT\n\nRows of glass cases. Swords. Crowns. Masks.\n\nThe last case is empty.',
    why: 'We “see” the slow move and the close-up without being told about either.',
    task: 'Lead us through a room to one surprising thing, using only what is there.', checks: [heading, actions(2), short] },
  { id: 'first-meeting', section: 'Common mistakes', title: 'Meeting someone new',
    text: ['The first time a person appears, their name usually goes in capitals in the action line. It flags a new role for everyone reading.', 'An age and one telling detail are often enough. After that, write the name normally.'],
    bad: 'EXT. PARK - DAY\n\nA man called Frank sits on a bench. He is tall with brown hair, brown eyes, a brown coat and brown shoes.', good: 'EXT. PARK - DAY\n\nFRANK (70s) sits on a bench in a suit that fitted him once. He has brought two sandwiches.',
    why: 'The suit and the second sandwich tell us more than eye color.',
    task: 'Bring in a new character with a name in capitals, an age and one detail.', checks: [heading, caps] },
  { id: 'too-many-asides', section: 'Common mistakes', title: 'Too many parentheticals',
    text: ['When every line has a note on how to say it, none of them stand out, and actors may feel boxed in.', 'Try taking them all out. Put back only the one the scene needs.'],
    bad: 'INT. LIFT - DAY\n\nIVY\n(nervously)\nIs it stuck?\n\nREG\n(calmly)\nIt’s resting.\n\nIVY\n(angrily)\nLifts don’t rest!', good: 'INT. LIFT - DAY\n\nIVY\nIs it stuck?\n\nREG\nIt’s resting.\n\nIVY\nLifts don’t rest!',
    why: 'The words were already nervous, calm and angry.',
    task: 'Trim these down to one parenthetical or none. Clear one out, then Backspace removes the line.', fix: true, checks: [speaks(3), fewAsides] },
  { id: 'as-you-know', section: 'Common mistakes', title: 'Telling people what they know',
    text: ['Two people rarely tell each other facts they both already know. When they do, we can hear the writer talking to us.', 'Try letting a stranger ask, or let the fact come out in an argument. Or show it, and trust us to work it out.'],
    bad: 'INT. OFFICE - DAY\n\nBEA\nAs you know, Gil, you are my brother and we have run this shop for ten years.', good: 'INT. OFFICE - DAY\n\nBEA\nTen years I’ve done your invoices.\n\nGIL\nMum said you liked it.\n\nBEA\nMum said a lot of things.',
    why: 'We learn they are family, and partners, and how each of them feels about it.',
    task: 'Let us find out how two people know each other without either one saying it straight.', checks: [heading, speaks(2), people(2)] },
  // ---------- Professional touches ----------
  { id: 'strong-verbs', section: 'Professional touches', title: 'Strong, simple verbs',
    text: ['Script guides agree on this one: “walks” is quicker than “is walking”, and it feels like it is happening now.', 'Then see if a more exact verb can do the work of two words. “Walks slowly” might be “shuffles”, “creeps” or “drifts”, and each one is a different person.'],
    bad: 'INT. WARD - NIGHT\n\nA nurse is walking slowly down the corridor. She is carrying a lamp.', good: 'INT. WARD - NIGHT\n\nA nurse creeps down the corridor.\n\nHer lamp shakes.',
    why: 'Fewer words, and now we wonder what she is afraid of.',
    task: 'Write two action lines for someone in a hurry, with a plain verb in each.', checks: [heading, actions(2), short] },
  { id: 'capitals', section: 'Professional touches', title: 'When to use capitals',
    text: ['Besides new characters, writers often put an important sound or object in capitals. It helps the people who have to find that object or make that sound.', 'It is a matter of style. If everything is in capitals, nothing stands out, so many writers keep it to one or two a page.'],
    bad: 'INT. HALLWAY - NIGHT\n\n!The PHONE RINGS on the TABLE by the LAMP. Ida WALKS to the DOOR.', good: 'INT. HALLWAY - NIGHT\n\nThe phone RINGS on the table. Beside it, a train TICKET with her name on it.',
    why: 'The sound and the ticket jump out, because nothing else does.',
    task: 'Write a short scene with one sound or object that matters, in capitals.', checks: [heading, caps] },
  { id: 'still-talking', section: 'Professional touches', title: 'Still the same person talking',
    text: ['When someone speaks, does something, then speaks again, many writers add (CONT’D) after the second name. It is short for “continued”.', 'It tells the reader they have not missed anyone. When a speech runs over a page, the app adds this for you.'],
    bad: 'INT. GARAGE - DAY\n\nMO\nIt just needs a push.\n\nThe bumper falls off.\n\nMO\nA gentle push.', good: "INT. GARAGE - DAY\n\nMO\nIt just needs a push.\n\nThe bumper falls off.\n\nMO (CONT'D)\nA gentle push.",
    why: 'At a glance, it is still Mo, digging deeper.',
    task: 'Click the end of the second MO and add (CONT’D).', fix: true, checks: [speaks(2), contd] },
  { id: 'phone-calls', section: 'Professional touches', title: 'Phone calls',
    text: ['If we stay with one person, mark the voice on the line (V.O.), because they are somewhere else.', 'To show both ends, set up each place with its own heading, then write INTERCUT once. After that you can write the talk normally. Guides suggest picking one way for each call.'],
    bad: 'INT. KITCHEN - NIGHT\n\nOLA\nHello?\n\nINT. BUNGALOW - NIGHT\n\nNAN\nIs the oven off?\n\nINT. KITCHEN - NIGHT\n\nOLA\nIt is now.', good: 'INT. KITCHEN - NIGHT\n\nOla answers the phone.\n\nNAN (V.O.)\nIs the oven off?\n\nSmoke curls past Ola’s ear.\n\nOLA\nIt is now.',
    why: 'One heading instead of three, and we get to watch Ola while Nan talks.',
    task: 'Write a short call where we stay with one person. The V.O. button appears when you are on a name.', checks: [heading, ext('V.O.'), speaks(2)] },
  { id: 'words-on-screen', section: 'Professional touches', title: 'Texts and signs',
    text: ['A simple way to show a text message or a sign is in the action, with the exact words in quote marks.', 'Guides differ here. Some writers lay texts out like dialogue. Most agree on the main thing: choose one way and use it all through the script.'],
    bad: 'INT. BUS - DAY\n\nHer phone gets a message from her brother and it says that he is not coming.', good: 'INT. BUS - DAY\n\nHer phone BUZZES. A text from her brother:\n\n“Not coming. Sorry x”',
    why: 'We read the exact words when she does, and the kiss at the end hurts.',
    task: 'Have someone get a message. Put its exact words in quote marks in an action line.', checks: [heading, actionHas('An action line with words in quote marks', /[“"][^”"]+[”"]/)] },
  { id: 'montage', section: 'Professional touches', title: 'Montages',
    text: ['A montage is a run of quick pictures that shows time passing or a skill growing. A common way to write one is the word MONTAGE, a colon, and a short title.', 'Then give each picture its own short line, and say when it ends. A montage works best when something is different by the last picture.'],
    bad: 'INT. RINK - DAY\n\nThere is a montage where Bo learns to skate and he gets better.', good: 'INT. RINK - DAY\n\n!MONTAGE: BO LEARNS TO SKATE\n\n-- Bo clings to the wall.\n\n-- Bo clings to a small child.\n\n-- The small child clings to Bo.\n\n!END MONTAGE',
    why: 'Three pictures tell the whole story, and the last one flips the second.',
    task: 'Write a montage with a title and three short pictures, then end it.', checks: [actionHas('A line that starts with MONTAGE', /^MONTAGE\b/i), actionHas('A line that says END MONTAGE', /^END (OF )?MONTAGE\b/i), actions(5)] },
  { id: 'flashbacks', section: 'Professional touches', title: 'Flashbacks',
    text: ['When a story jumps back in time, tell the reader clearly on the way in and on the way out. FLASHBACK: and END FLASHBACK are the usual signs.', 'In between, write normal scenes. If we could follow the story without the flashback, it might be stronger left out.'],
    bad: 'INT. ATTIC - NIGHT\n\nRuth opens a music box and remembers being a little girl in the same attic.', good: 'INT. ATTIC - NIGHT\n\nRuth opens a music box.\n\n!FLASHBACK:\n\nINT. ATTIC - DAY\n\nA small girl winds the same box and hides it.\n\n!END FLASHBACK\n\nINT. ATTIC - NIGHT\n\nRuth reaches into the same hiding place.',
    why: 'We know exactly when we are, and the past changes what she does now.',
    task: 'Go back in time for one short scene, then come back.', checks: [actionHas('A line that starts with FLASHBACK', /^FLASHBACK\b/i), actionHas('A line that says END FLASHBACK', /^END (OF )?FLASHBACK\b/i), headings(2)] },
  { id: 'music-cues', section: 'Professional touches', title: 'Music cues',
    text: ['When music really matters to a moment, give it its own line: MUSIC, a colon, and a few words on how it feels. Say when it stops, too.', 'Most scripts leave the choice of song open, since famous songs can be costly to use. Naming a mood keeps it open. One or two cues stand out more than ten. Typing “music: soft piano” and pressing Enter writes one for you.'],
    bad: 'INT. BALLROOM - NIGHT\n\nThere is some music and it is nice and then it is not playing any more when he walks in.', good: 'INT. BALLROOM - NIGHT\n\n!MUSIC: A slow waltz, slightly out of tune.\n\nCouples turn under paper stars.\n\nThe doors open. It is HENRIK.\n\n!MUSIC STOPS.',
    why: 'The silence announces him better than any line could.',
    task: 'Start some music in a scene, then make it stop for a reason.', checks: [heading, actionHas('A line that starts with MUSIC:', /^MUSIC:\s*\S/), actionHas('A line that says the music stops or fades', /^MUSIC\b[^:]*\b(STOPS?|FADES?|OUT|ENDS?|CUTS?)\b/i)] },
  { id: 'music-in-the-room', section: 'Professional touches', title: 'Music they can hear too',
    text: ['Some music is only for us. Some is in the room, from a radio, a band or a phone, and the people in the scene can hear it.', 'When it is in the room, say where it comes from. Then somebody can turn it up, hate it, or dance.'],
    bad: 'INT. TAXI - NIGHT\n\n!MUSIC: Something cheerful.\n\nNora cries in the back seat.', good: 'INT. TAXI - NIGHT\n\nNora cries in the back seat.\n\n!MUSIC: Cheerful pop, from the taxi’s radio.\n\nThe DRIVER meets her eyes in the mirror. He turns it off.',
    why: 'Because the driver can hear it, he can be kind about it.',
    task: 'Put music in the room, name where it comes from, and have someone react.', checks: [heading, actionHas('A MUSIC: line that says where it comes from', /^MUSIC:.*\b(from|on|through|by)\b/i), actions(3)] },
  { id: 'sound-and-silence', section: 'Professional touches', title: 'Sound and silence',
    text: ['A sound can arrive before the thing that makes it, and that is often scarier or funnier than seeing it.', 'If a sound is the point of the moment, give it its own line with SOUND and a colon. Smaller sounds can stay inside the action. Silence counts as well.'],
    bad: 'INT. CABIN - NIGHT\n\nA bear comes in and makes a noise.', good: 'INT. CABIN - NIGHT\n\nWren counts the matches. Four.\n\n!SOUND: Something heavy brushes the outside wall.\n\nShe holds her breath.\n\n!SOUND: Nothing. Then, a sniff.',
    why: 'We have not seen a bear. We are already sure there is one.',
    task: 'Let us hear something before anyone sees it.', checks: [heading, actionHas('A line that starts with SOUND:', /^SOUND:\s*\S/), actions(3)] },
  { id: 'place-and-date', section: 'Professional touches', title: 'Place and date on screen',
    text: ['When we need to read where or when we are, writers often use SUPER, short for superimpose: words laid over the picture.', 'Put the exact words in quote marks. It works best when the picture alone cannot tell us.'],
    bad: 'EXT. HARBOUR - DAWN\n\nIt is 1912 and this is Belfast, which the audience finds out.', good: 'EXT. HARBOUR - MORNING\n\nCranes over a black hull the size of a street.\n\n!SUPER: “Belfast, 1912”',
    why: 'Two words on screen, and everyone knows which ship it is.',
    task: 'Open on a place, then tell us where or when with a SUPER line.', checks: [heading, actionHas('A line that starts with SUPER: and has words in quote marks', /^SUPER:\s*[“"][^”"]+[”"]/)] },
  { id: 'intercut', section: 'Professional touches', title: 'Cutting between two places',
    text: ['If we want to see both ends of a phone call, give each place its own heading first. Then write INTERCUT, and carry on with the talk.', 'After that line there is no need to repeat the headings. Say when it ends if the scene goes on.'],
    bad: 'INT. BOOTH - NIGHT\n\nIVO\nI’m outside.\n\nINT. LOFT - NIGHT\n\nTESSA\nOutside where?\n\nINT. BOOTH - NIGHT\n\nIVO\nLook down.', good: 'INT. BOOTH - NIGHT\n\nIvo dials.\n\nINT. LOFT - NIGHT\n\nTessa’s phone rings.\n\n!INTERCUT BETWEEN THE BOOTH AND THE LOFT\n\nIVO\nI’m outside.\n\nTESSA\nOutside where?\n\nIVO\nLook down.',
    why: 'The talk runs without bumps, and the director is free to choose whose face we see.',
    task: 'Set up two places, then write INTERCUT and a short call.', checks: [headings(2), actionHas('A line that starts with INTERCUT', /^INTERCUT\b/i), speaks(2), people(2)] },
  { id: 'before-you-send', section: 'Professional touches', title: 'Before you send it',
    text: ['Listen to it first. Read aloud, in the ⋯ menu at the top right, catches missing words and stiff lines that your eyes skip.', 'Then check the title page has your name and a way to reach you, unless it is a contest that asks you to leave them off. Scene numbers are usually added later, when a film is being planned.'],
    bad: 'INT. CAFE - DAY\n\nMia sit down and look for for her bag.\n\nMIA\nWheres my bag.', good: 'INT. CAFE - DAY\n\nMia sits down and reaches for her bag.\n\nMIA\nWhere’s my bag?',
    why: 'Small slips are easy to fix, and they are often the first thing a stranger notices.',
    task: 'Write a few lines, then read them out loud before you call it done.', checks: [heading, action, speaks(1)] },
  // ---------- Co-writing ----------
  { id: 'share-the-work', section: 'Co-writing', title: 'Share out the scenes',
    text: ['You can both type in the same script at once. It is often calmer to take different scenes and swap when you are done.', 'Adding all the headings first, with one line about each, gives you both the same map. When you write apart, your copies join up the next time you are both online with the script open.'],
    bad: 'INT. CAFE - DAY\n\nThey meet and talk and then there is a chase and it ends at the harbour.', good: 'INT. CAFE - DAY\n\nThey meet. He lies about his name.\n\nEXT. MARKET - DAY\n\nThe chase.\n\nEXT. HARBOUR - EVENING\n\nShe finds out who he is.',
    why: 'Three clear scenes, so two people can each pick one.',
    task: 'Lay out three scenes to split with a partner: a heading and one line each.', checks: [headings(3), actions(3)] },
  { id: 'leave-notes', section: 'Co-writing', title: 'Notes, not brackets',
    text: ['Comments typed into the script can end up in the PDF by accident. The Notes button pins a comment to a line instead, and you can say who it is for.', 'It can help to say what you felt as a reader, and let your partner choose the fix.'],
    bad: 'INT. ATTIC - NIGHT\n\nDust hangs in the light. [BEN IS THIS TOO SLOW??]\n\nANA\nDid you hear that?', good: 'INT. ATTIC - NIGHT\n\nDust hangs in the light.\n\nANA\nDid you hear that?',
    why: 'The page stays clean, and the question lives in a note that can be ticked off.',
    task: 'Take the bracketed comment out of the script.', fix: true, checks: [noBrackets, heading, speaks(1)] },
  { id: 'same-names', section: 'Co-writing', title: 'Agree on names',
    text: ['Two writers easily end up with two spellings of one person. The app then sees two characters.', 'Picking from the “who’s talking” list keeps names matching. “Rename character” joins up any that have drifted apart.'],
    bad: 'INT. CLINIC - DAY\n\nDR SHAH\nSit down, please.\n\nTESS\nIs it bad?\n\nDOCTOR SHAH\nIt’s a splinter.', good: 'INT. CLINIC - DAY\n\nDR SHAH\nSit down, please.\n\nTESS\nIs it bad?\n\nDR SHAH\nIt’s a splinter.',
    why: 'One doctor, one name, everywhere.',
    task: 'Three names, but only two people. Click the odd one out and pick the right name from the toolbar.', fix: true, checks: [speaks(3), people(2)] },
];
// ---------- the quick guide ----------
export interface Tip { when: string; use: string; lesson: string }
export const GUIDE: { title: string; tips: Tip[] }[] = [
  { title: 'Starting', tips: [
    { when: 'You are opening the script', use: 'Write FADE IN: and then your first scene heading. Or go straight to the heading.', lesson: 'open-and-close' },
    { when: 'You do not know how to begin a scene', use: 'Skip the hellos. Start just before something goes wrong.', lesson: 'start-late' }] },
  { title: 'New scene, or same scene?', tips: [
    { when: 'We go somewhere else', use: 'New scene heading.', lesson: 'new-scene' },
    { when: 'Time jumps, even in the same place', use: 'New scene heading ending in LATER, or the new time of day.', lesson: 'new-scene' },
    { when: 'Someone walks straight into the next room', use: 'New scene heading ending in CONTINUOUS.', lesson: 'new-scene' },
    { when: 'Someone new comes in, or the mood changes', use: 'Same scene. Just write an action line.', lesson: 'new-scene' },
    { when: 'You are not sure a scene is needed', use: 'Ask what is different after it. If nothing is, try cutting it or joining it to another.', lesson: 'needs-a-scene' },
    { when: 'You are not sure when to stop', use: 'End soon after the thing that changes. Leave before the goodbyes.', lesson: 'start-late' }] },
  { title: 'Showing things', tips: [
    { when: 'Something happens that we can see or hear', use: 'Action, in the present tense.', lesson: 'action-lines' },
    { when: 'You imagine a new picture', use: 'Press Enter and start a new action line.', lesson: 'short-blocks' },
    { when: 'Someone feels something', use: 'Action. Show what they do about it.', lesson: 'show-it' },
    { when: 'A person appears for the first time', use: 'Action, with their name in CAPITALS and one detail.', lesson: 'first-meeting' },
    { when: 'A sound or object really matters', use: 'Put that one word in CAPITALS.', lesson: 'capitals' },
    { when: 'Music starts, stops or matters', use: 'The Cue button, or type music: and a few words about it.', lesson: 'music-cues' },
    { when: 'We hear it before we see it', use: 'A SOUND: line of its own.', lesson: 'sound-and-silence' },
    { when: 'We need to read where or when we are', use: 'SUPER: and the words in quote marks.', lesson: 'place-and-date' },
    { when: 'There is a text message or a sign', use: 'Action, with the exact words in quote marks.', lesson: 'words-on-screen' }] },
  { title: 'Talking', tips: [
    { when: 'Someone speaks', use: 'Their name, then dialogue under it.', lesson: 'names-and-dialogue' },
    { when: 'You could say it or show it', use: 'Show it. Save talk for when they want something or are hiding something.', lesson: 'when-to-speak' },
    { when: 'A line could be taken the wrong way', use: 'A short parenthetical, like (joking).', lesson: 'parentheticals' },
    { when: 'They are nearby, but we cannot see them', use: 'O.S. after the name.', lesson: 'voices' },
    { when: 'They are on the phone, or narrating', use: 'V.O. after the name.', lesson: 'phone-calls' },
    { when: 'They speak, do something, then speak again', use: '(CONT’D) after the second name.', lesson: 'still-talking' },
    { when: 'A speech fills a big part of the page', use: 'Break it with a small action.', lesson: 'long-speeches' }] },
  { title: 'Playing with time', tips: [
    { when: 'Lots of short moments, or someone learning something', use: 'A montage.', lesson: 'montage' },
    { when: 'The story jumps into the past', use: 'FLASHBACK: on the way in, END FLASHBACK on the way out.', lesson: 'flashbacks' }] },
  { title: 'Leaving a scene', tips: [
    { when: 'You are going to the next scene as normal', use: 'Nothing. Just write the next heading.', lesson: 'transitions' },
    { when: 'The jump itself is a shock or a joke', use: 'SMASH CUT TO:', lesson: 'transitions' },
    { when: 'The script is over', use: 'FADE OUT. Then read it aloud and check it before you send it.', lesson: 'before-you-send' }] },
];
export const lesson = (id: string) => LESSONS.find(l => l.id === id);

// ---------- example scenes ----------
export interface Example { id: string; title: string; kind: string; script: string; notes: { on: string; text: string }[] }
export const EXAMPLES: Example[] = [
  { id: 'lane-six', title: 'Lane Six', kind: 'Horror',
    script: `INT. PUBLIC POOL - NIGHT

Half the lights are off. The water is flat as glass.

MARGUERITE (60s), in a cleaner's tabard, mops the tiles. She comes to a wet footprint. Small. Bare. She mops it away.

Behind her, there is another one.

She mops that too. Slower.

MARGUERITE
We're closed, love.

Her voice comes back off the walls. Nothing else does.

She follows the prints with her eyes. They climb out of lane six. They cross the tiles. They stop exactly where she is standing.

She looks down. Her own shoes are dry.

MARGUERITE
(quietly)
Whose are you?

A drip.

She doesn't look at the pool. She looks at her bucket.

The water in it trembles, ring after ring, as if somebody were standing up.

The last light clicks off.

CHILD (O.S.)
You missed one.`,
    notes: [
      { on: 'Half the lights', text: 'Two plain facts and we are already uneasy. “Flat as glass” also makes us wait for the water to move.' },
      { on: 'MARGUERITE (60s)', text: 'New name in capitals, an age, a job. We learn who she is from what she is doing.' },
      { on: 'Behind her', text: 'One line, alone. The space around it is the pause before she turns.' },
      { on: "We're closed", text: 'She is being kind to it. That is scarier than a scream, and it makes us like her.' },
      { on: "She doesn't look at the pool", text: 'We expect the pool. The scene sends us to the bucket, which is much closer.' },
      { on: 'CHILD (O.S.)', text: 'O.S. keeps the child out of sight, and the line turns her own job against her.' },
    ] },
  { id: 'wrong-funeral', title: 'The Wrong Funeral', kind: 'Comedy',
    script: `INT. CHAPEL - DAY

Rows of people in black. A coffin under white flowers.

In the third row, DENISE (40s) weeps into a scarf. Her brother COLIN (40s) reads the order of service. He reads it again.

COLIN
Denise.

DENISE
He taught me to swim.

COLIN
Who's Geoffrey?

She stops crying. She looks at the coffin. She looks at the photograph on the coffin. She has never seen this man in her life.

DENISE
We go on three.

They rise. So does the VICAR, beaming, arms wide.

VICAR
And here is the family.

Every head turns.

COLIN
(under his breath)
You start.`,
    notes: [
      { on: 'In the third row', text: 'The joke is planted here without a wink. “He reads it again” is all the warning we get.' },
      { on: 'He taught me to swim', text: 'She is not answering him. Two people having different conversations is a gift for comedy.' },
      { on: 'She stops crying', text: 'Three short looks in a row. We work it out at the same speed she does.' },
      { on: 'We go on three', text: 'She has a want now: get out. The very next thing that happens blocks it.' },
      { on: 'You start', text: 'It ends before the speech. What we imagine is funnier, and we left early.' },
    ] },
  { id: 'half-the-plates', title: 'Half the Plates', kind: 'Drama',
    script: `INT. KITCHEN - MORNING

Two cardboard boxes on the floor. One says HIS. One says HERS. Both are in the same handwriting.

RUTH (50s) wraps a plate in newspaper. PETE (50s) holds the next one ready for her. They have done this before, moving in.

PETE
There's nine.

RUTH
There were twelve.

PETE
Christmas. The dog. And you threw one.

RUTH
At the wall.

PETE
Near the wall.

She almost laughs. She puts four plates in HIS. Four in HERS.

One left. Neither of them picks it up.

PETE
Are you hungry?

Ruth looks at the boxes. She looks at the plate.

RUTH
There's eggs.`,
    notes: [
      { on: 'Two cardboard boxes', text: 'We know what is happening before anyone speaks. The handwriting tells us who is doing the work.' },
      { on: 'Christmas. The dog', text: 'A whole marriage in a list of broken plates. Nobody has to explain the past.' },
      { on: 'Near the wall', text: 'A tiny correction, and suddenly they are a couple again.' },
      { on: 'One left', text: 'Nine does not split in two. The plate is the problem they cannot say out loud.' },
      { on: "There's eggs", text: 'She does not say “stay”. Something has still changed since the scene began.' },
    ] },
  { id: 'platform-two', title: 'Platform Two', kind: 'Thriller',
    script: `EXT. TRAIN STATION - NIGHT

One bench. One lamp. A clock that says 11:52.

IMRAN (30s) sits with a violin case on his knees. He holds it like it might go off.

His phone buzzes.

VOICE (V.O.)
Put it on the bench and get on the train.

IMRAN
You said you'd bring her.

VOICE (V.O.)
She's on the train.

Lights on the rails. The train slides in and stops. Its doors open.

Through the window, a GIRL (8) in a yellow coat. She lifts her hand to wave.

Then she shakes her head. Very slightly. No.

Imran stays where he is.

IMRAN
Tell me what she's wearing.

Silence on the line. The doors start to close.`,
    notes: [
      { on: 'One bench', text: 'Fragments work well for tension. The clock quietly tells us that time matters.' },
      { on: 'IMRAN (30s)', text: 'We never learn what is in the case. How he holds it is enough.' },
      { on: 'VOICE (V.O.)', text: 'V.O. because the caller is on the phone, not on the platform.' },
      { on: 'Then she shakes her head', text: 'The turn. One word, “No”, changes what he should do and we do not know why yet.' },
      { on: 'Silence on the line', text: 'It stops on a question. The closing doors put a clock on the answer.' },
    ] },
];
export const noteLines = (e: Example) => { const b = sample(e.script); return e.notes.map(n => ({ text: n.text, line: b.findIndex(x => textOf(x).startsWith(n.on)) })); };
