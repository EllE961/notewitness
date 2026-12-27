# How it recognises a song

The method is the one Avery Wang described in
[An Industrial-Strength Audio Search Algorithm](https://www.princeton.edu/~cuff/ele201/files/Wang03-shazam.pdf) (ISMIR 2003).
The code, the decision rule and the numbers below are this project's own.

## From sound to peaks

1. The sound is mixed to one channel and brought to 11,025 samples a second, so pitches up to about 5,500 Hz remain.
2. A spectrogram is made from windows of 1,024 samples, one every 256 samples (23 ms).
3. A point is kept when it is the loudest within 9 windows and 10 pitch bins on every side. That leaves about 40 peaks a
   second. How loud a peak is gets thrown away, so volume and equaliser settings hardly matter.

A stored song is only this list, two bytes a peak. The 56 songs in the app take 845 KB.

## From peaks to votes

Each peak is joined to the next few within 1.5 seconds. A pair gives one number, the hash, made of its first pitch, the
step in pitch and the step in time. The index lists every song and time at which each hash occurs.

For a clip, each hash that is found votes for a song and a starting position. Wrong songs collect votes at scattered
positions. The right one collects them at a single position.

- The clip never starts exactly on a stored window, so it is read at four starting points inside one window.
- Noise adds peaks between those that belong together, so a clip pairs each peak with nine others, a stored song with six.
- Hashes found more than 400 times are skipped. They are held notes and drum loops.

## From votes to a name

The five songs with the most votes get a second look. The clip's peaks are laid over the song and the coinciding ones are
counted. The score says how many standard deviations that count is above chance. Chance is worked out from how often this
song has a peak at that pitch, so agreeing on its favourite note counts for little.

The evidence is the product of three things:

- how far the score is above the runner-up's
- how far the votes are ahead of the runner-up's
- the share of the clip's peaks that the song explains

A name is given when the evidence passes a limit set on the tuning songs. The runner-up matters most: two pieces from one
album can share an instrument, a key and a drum loop, and then both of them score well.

If normal speed finds nothing, the clip is tried at ten other speeds from 95% to 105%, with a higher limit.

## While listening

The app looks after 2 seconds and then every half second, up to 12. Other speeds are tried at 6, 9 and 12 seconds. It
stops at the first name. More looks give more chances to be wrong, so the measurement called "live" makes the same looks.
