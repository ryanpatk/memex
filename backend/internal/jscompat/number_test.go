package jscompat

import "testing"

func TestNumberString(t *testing.T) {
	// Expected values from node: String(v).
	cases := map[float64]string{
		1: "1", 0.1: "0.1", 1e21: "1e+21", 1e-7: "1e-7", 123456789012345680000: "123456789012345680000",
		1.5e-10: "1.5e-10", 9007199254740992: "9007199254740992", 0.000001: "0.000001", 1e300: "1e+300",
		5e-324: "5e-324", -2.5: "-2.5", 100: "100", 1.25e22: "1.25e+22",
	}
	for f, want := range cases {
		if got := NumberString(f); got != want {
			t.Errorf("NumberString(%v) = %q, want %q", f, got, want)
		}
	}
	v, err := Parse([]byte(`{"a":1.0,"b":1e2,"c":-0}`))
	if err != nil {
		t.Fatal(err)
	}
	if got := MustStringify(v); got != `{"a":1,"b":100,"c":0}` {
		t.Errorf("round trip = %s", got)
	}
}
