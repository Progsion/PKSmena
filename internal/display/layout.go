// Package display positions notifications within the selected monitor's
// work area. Virtual desktop coordinates can be negative.
package display

type Rect struct{ Left, Top, Right, Bottom int32 }
type Screen struct {
	ID      string
	Primary bool
	Area    Rect
}

func Select(screens []Screen, id string, fallback Rect) Rect {
	for _, s := range screens {
		if id != "" && s.ID == id {
			return s.Area
		}
		if s.Primary {
			fallback = s.Area
		}
	}
	return fallback
}

func Place(area Rect, pos string, w, h, pad int32) (int32, int32) {
	x, y := area.Right-w-pad, area.Bottom-h-pad
	switch pos {
	case "tl":
		x, y = area.Left+pad, area.Top+pad
	case "tr":
		y = area.Top + pad
	case "bl":
		x = area.Left + pad
	case "center":
		x, y = area.Left+(area.Right-area.Left-w)/2, area.Top+(area.Bottom-area.Top-h)/2
	}
	return max(area.Left, min(x, area.Right-w)), max(area.Top, min(y, area.Bottom-h))
}

func Alpha(percent int) uint8 {
	return uint8((255*(100-max(0, min(percent, 80))) + 50) / 100)
}
