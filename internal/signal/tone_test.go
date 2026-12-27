package signal

import (
	"encoding/binary"
	"math"
	"testing"
)

func TestVolumeAndPulses(t *testing.T) {
	for pct, db := range map[int]int32{0: -10000, 1: -4000, 10: -2000, 50: -602, 100: 0} {
		if HundredthsDB(pct) != db {
			t.Error(pct, HundredthsDB(pct))
		}
		for _, alarm := range []bool{false, true} {
			b := WAV(pct, alarm)
			if string(b[:4]) != "RIFF" || string(b[8:12]) != "WAVE" || int(binary.LittleEndian.Uint32(b[40:])) != len(b)-44 {
				t.Fatal("invalid header")
			}
			var peak float64
			var starts int
			active := false
			for i := 44; i < len(b); i += 2 {
				n := int16(binary.LittleEndian.Uint16(b[i:]))
				peak = max(peak, math.Abs(float64(n)))
				if n != 0 && !active {
					starts++
					active = true
				}
				if (i-44)/2 == 8000 {
					active = false
				}
			}
			want := 1
			if alarm {
				want = 2
			}
			if pct == 0 {
				want = 0
			}
			if starts != want || int(peak) != 135*pct {
				t.Error(pct, alarm, peak, starts)
			}
		}
	}
}
