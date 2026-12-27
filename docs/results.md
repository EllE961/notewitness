# How well it works

These numbers come from one run on songs that were never played while the engine was tuned. The raw figures are in
[results.json](results.json), and `notewitness eval` makes them.

## What was played

- The index holds the full length of 56 songs. 28 of them were used for tuning, and the other 28 are the ones played here.
- 42 songs that are not in the index were played too. The right answer to those is no name.
- Each line below is 200 clips of known songs and 200 clips of unknown ones, cut at random places.
- Noise and damage are added by the program. "Rain" is steady noise, "voices" is a made-up crowd, "music" is another song
  playing over it. 0 dB means the noise is as loud as the music, and minus 5 dB means it is louder.

These are computer tests. A real phone in a real room was not measured.

## Listening as the app does

Up to 12 seconds, stopping at the first name. The wait is the middle one of the correct answers.

| What was played | Named correctly | Wrong name | Unknown song given a name | Wait |
|---|---|---|---|---|
| rain at 5 dB | 99.0% | 0.0% | 0.0% | 2 s |
| rain at 0 dB | 96.0% | 0.0% | 0.0% | 2.5 s |
| voices at 5 dB | 97.0% | 0.0% | 0.0% | 2 s |
| voices at 0 dB | 91.0% | 0.0% | 0.0% | 2 s |
| played 2% too fast, rain at 5 dB | 97.0% | 0.0% | 0.0% | 6 s |

## Clips of a fixed length

One look at the clip, with rain over it. The first number is known songs named correctly, the second is unknown songs given a name.

| Length | No noise | 10 dB | 5 dB | 0 dB | -5 dB |
|---|---|---|---|---|---|
| 2 s | 100.0%, 0.5% | 89.0%, 0.5% | 82.0%, 0.0% | 58.5%, 0.0% | 23.0%, 0.0% |
| 3 s | 100.0%, 2.0% | 95.5%, 0.0% | 87.5%, 0.0% | 69.5%, 0.0% | 29.5%, 0.0% |
| 5 s | 100.0%, 2.0% | 98.0%, 0.5% | 91.0%, 0.0% | 73.5%, 0.0% | 43.5%, 0.0% |
| 8 s | 100.0%, 3.5% | 100.0%, 0.0% | 98.5%, 0.0% | 85.5%, 0.0% | 56.0%, 0.0% |
| 12 s | 100.0%, 5.5% | 99.5%, 1.5% | 98.0%, 0.5% | 92.5%, 0.0% | 68.0%, 0.0% |

Before building I set a target of 95% for 5 seconds at 0 dB. It reaches 73.5%, so that target was missed. Listening for longer is what closes the gap.

## Other sounds over 5 seconds

| Noise | 10 dB | 5 dB | 0 dB | -5 dB |
|---|---|---|---|---|
| voices | 95.0%, 1.5% | 95.0%, 0.5% | 73.5%, 0.5% | 40.5%, 0.0% |
| music | 99.0%, 2.0% | 96.5%, 1.0% | 89.0%, 2.0% | 77.0%, 2.0% |

## Damaged sound

5 seconds with rain at 5 dB, and then:

| Damage | Named correctly | Unknown song given a name |
|---|---|---|
| a small phone speaker | 99.5% | 1.0% |
| the echo of a room | 83.5% | 0.0% |
| a microphone that is overloaded | 83.0% | 0.0% |
| all three | 89.5% | 0.0% |

## Wrong speed

8 seconds with rain at 5 dB.

| Speed | Named correctly | Unknown song given a name |
|---|---|---|
| -5% | 95.0% | 0.0% |
| -3% | 95.0% | 0.0% |
| -2% | 91.0% | 0.0% |
| -1% | 94.0% | 0.0% |
| +1% | 92.0% | 0.0% |
| +2% | 91.0% | 0.0% |
| +3% | 94.5% | 0.0% |
| +5% | 89.5% | 0.0% |

## Its mistakes

Of 10,000 clips of unknown songs, 54 were given a name. Most come from a few pairs of songs by the same artist:

| Played | It said | Times |
|---|---|---|
| Can't Stop My Feet ! | Roller Fever | 25 |
| Talk to me | Harsh Love | 10 |
| childhood memories are stupid trauma fuel | dot dot dot nothing happens dot dot dot | 5 |
| A group of people resisting | Jenifer The Game | 3 |
| Waltz no.8 - Op.64 no.3_ Ab-major | Harsh Love | 2 |
| Sunset on the beach | Roller Fever | 2 |

One correction was made between a first partial run and this one. A song in the unknown set, a waltz by Chopin, was given
the name of a song in the index 25 times. Comparing the sound showed that they were the same recording, uploaded under two
titles. The answer was right and my list was wrong, so the copy was removed and everything was run again. No limit or
setting was changed after seeing these songs. The one change to the engine in between is how it reports the position in the
song when a part repeats.

## Next to another program

[audfprint](https://github.com/dpwe/audfprint) by Dan Ellis is a well-known open program for the same job. It got the same 56
songs and the very same clips of 5 seconds. "Denser" stores more peaks (`-n 70 -F 5`, and `-i 4` for clips), which
suits short clips better than its defaults. In both cases its default of 5 agreeing hashes counts as a match. A
higher number would give fewer false names, and fewer correct ones too.

The first number is known songs named correctly, the second is unknown songs given a name.

| Clips | Notewitness | audfprint | audfprint, denser |
|---|---|---|---|
| no noise | 100.0%, 2.0% | 91.5%, 4.5% | 99.5%, 25.0% |
| rain at 5 dB | 91.0%, 0.0% | 33.5%, 1.5% | 70.5%, 30.5% |
| rain at 0 dB | 73.5%, 0.0% | 16.5%, 1.0% | 50.0%, 39.0% |
| rain at -5 dB | 43.5%, 0.0% | 7.0%, 0.0% | 29.0%, 50.5% |
| voices at 0 dB | 73.5%, 0.5% | 29.5%, 4.5% | 52.5%, 13.0% |
| music at 0 dB | 89.0%, 2.0% | 46.0%, 4.0% | 82.5%, 22.5% |

Read this with care. audfprint is built for large libraries and longer clips, and someone who knows it well could set it
better. I tuned my own program on songs like these and did not tune theirs.
