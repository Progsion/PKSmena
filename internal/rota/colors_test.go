package rota

import "testing"

func TestShiftAndTodayColors(t *testing.T) {
	for _, color := range []string{"#000000", "#ffffff", "#Ac18F2", "#0AA0AA"} {
		c := fixture()
		c.TodayColor = color
		c.Shifts[0].Color = color
		p := plan(t, c)
		if p.TodayColor != color || p.Shifts[0].Color != color {
			t.Fatal(p.Config)
		}
	}
	for _, name := range []string{"amber", "indigo", "blue", "teal", "rose", "purple"} {
		c := fixture()
		c.Shifts[0].Color = name
		if p := plan(t, c); p.Shifts[0].Color != name || p.TodayColor != "" {
			t.Fatal("old theme changed", name)
		}
	}
}

func TestRejectInvalidPaletteValues(t *testing.T) {
	for _, color := range []string{"#321", "001122", "#12345678", "#FFFFFG", "#a aaaa", " #123456", "red", "rgb(1,2,3)", "#123456;", "blue\""} {
		c := fixture()
		c.Shifts[0].Color = color
		if _, err := New(c); err == nil {
			t.Errorf("accepted shift color %q", color)
		}
		c = fixture()
		c.TodayColor = color
		if _, err := New(c); err == nil {
			t.Errorf("accepted frame color %q", color)
		}
	}
}
