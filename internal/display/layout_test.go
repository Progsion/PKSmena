package display

import "testing"

func TestScreenSelectionAndPlacement(t *testing.T) {
	left, primary, fallback := Rect{-1600, -200, 0, 660}, Rect{0, 0, 1920, 1040}, Rect{0, 0, 640, 480}
	screens := []Screen{{"one", true, primary}, {"two", false, left}}
	if Select(screens, "two", fallback) != left || Select(screens, "gone", fallback) != primary || Select(screens, "", fallback) != primary || Select(nil, "two", fallback) != fallback {
		t.Fatal("wrong screen")
	}
	for pos, want := range map[string][2]int32{"tl": {-1580, -180}, "tr": {-420, -180}, "bl": {-1580, 540}, "br": {-420, 540}, "center": {-1000, 180}} {
		x, y := Place(left, pos, 400, 100, 20)
		if [2]int32{x, y} != want {
			t.Error(pos, x, y)
		}
	}
}
func TestOpacity(t *testing.T) {
	for pct, want := range map[int]uint8{-10: 255, 0: 255, 50: 128, 80: 51, 95: 51} {
		if Alpha(pct) != want {
			t.Error(pct, Alpha(pct))
		}
	}
}
