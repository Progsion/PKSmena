package rota

import "testing"

func TestSoundCategoryByEvent(t *testing.T) {
	c := fixture()
	c.Shifts[0].Alarms = []Alarm{{"10:10", 0}}
	c.Personal = []PersonalAlarm{{"personal", c.Anchor, "11:00", "Отдельно", "daily", "", true}}
	c.Duties = []Duty{{ID: "kitchen", Name: "Кухня", Tasks: []Task{{"water", "Поставить воду", "10:30", true}}}}
	c.Sound = "mute"
	c.AlarmSound = "file"
	c.AlarmFile = "будильник.mp3"
	c.Volume = 0
	c.AlarmVolume = 63
	p := plan(t, c)
	h := History{}
	for _, event := range []struct {
		at    string
		alarm bool
	}{
		{"07:55", false}, {"10:10", true}, {"10:30", true}, {"11:00", true}, {"19:55", false},
	} {
		got := p.Due(clock(c.Anchor+" "+event.at+":03"), h)
		if len(got) != 1 || got[0].Alarm != event.alarm {
			t.Fatal(event, got)
		}
		tone := c.Tone(got[0].Alarm)
		if event.alarm && (tone.Mode != "file" || tone.Volume != 63 || tone.File != "будильник.mp3") {
			t.Error(tone)
		}
		if !event.alarm && (tone.Mode != "mute" || tone.Volume != 0) {
			t.Error(tone)
		}
	}
}
func TestRejectInvalidSoundSettings(t *testing.T) {
	for _, f := range []func(*Config){
		func(c *Config) { c.Volume = 101 },
		func(c *Config) { c.AlarmVolume = -1 },
		func(c *Config) { c.AlarmSound = "file"; c.AlarmFile = "bad.txt" },
		func(c *Config) { c.AlarmSound = "other" },
	} {
		c := fixture()
		f(&c)
		if _, err := New(c); err == nil {
			t.Fatal("bad settings accepted")
		}
	}
}

func TestSimultaneousSounds(t *testing.T) {
	c := fixture()
	for _, tc := range []struct {
		notice, alarm int
		wantAlarm     bool
	}{
		{0, 70, true}, {80, 0, false}, {90, 65, true}, {0, 0, false},
	} {
		c.Volume, c.AlarmVolume = tc.notice, tc.alarm
		batch := []Notice{{Title: "Открытие"}, {Alarm: true, Title: "Будильник"}}
		c.Prioritize(batch)
		if batch[0].Alarm != tc.wantAlarm || batch[0].Alarm == batch[1].Alarm {
			t.Fatal(tc, batch)
		}
	}
}
