// Package signal supplies a short non-musical alert at the application's
// selected volume. No changes are made to other Windows audio sessions.
package signal

import (
	"encoding/binary"
	"math"
)

// HundredthsDB is the gain used by DirectShow's IBasicAudio.
func HundredthsDB(volume int) int32 {
	if volume <= 0 {
		return -10000
	}
	return int32(math.Round(2000 * math.Log10(float64(min(volume, 100))/100)))
}

// WAV returns one short pulse, or two for an alarm. The gain is applied
// directly to PCM samples so a system beep can never bypass the slider.
func WAV(volume int, alarm bool) []byte {
	const rate = 24000
	const length = rate * 280 / 1000
	const spacing = rate * 390 / 1000
	count := length
	if alarm {
		count += spacing
	}
	buf := make([]byte, 44+2*count)
	copy(buf, "RIFF")
	le := binary.LittleEndian
	le.PutUint32(buf[4:], uint32(len(buf)-8))
	copy(buf[8:], "WAVEfmt ")
	le.PutUint32(buf[16:], 16)
	le.PutUint16(buf[20:], 1)
	le.PutUint16(buf[22:], 1)
	le.PutUint32(buf[24:], rate)
	le.PutUint32(buf[28:], rate*2)
	le.PutUint16(buf[32:], 2)
	le.PutUint16(buf[34:], 16)
	copy(buf[36:], "data")
	le.PutUint32(buf[40:], uint32(2*count))
	gain := float64(max(0, min(volume, 100))) * 135
	for i := range count {
		n := i % spacing
		if n >= length {
			continue
		}
		envelope := min(1.0, float64(n)/192, float64(length-n)/1200)
		sample := gain * envelope * math.Sin(2*math.Pi*740*float64(n)/rate)
		le.PutUint16(buf[44+i*2:], uint16(int16(math.Round(sample))))
	}
	return buf
}
