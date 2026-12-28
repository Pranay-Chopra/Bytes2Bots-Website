import json
import sys

MAX_EVENTS = 10000
_EVENTS = []
_CLOCK_US = 0


def _log(kind, data):
    if len(_EVENTS) < MAX_EVENTS:
        entry = {"t_us": _CLOCK_US, "kind": kind}
        entry.update(data)
        _EVENTS.append(entry)


class Pin:
    IN = 0
    OUT = 1
    PULL_UP = 2
    PULL_DOWN = 3

    def __init__(self, pin_id, mode=-1, pull=-1, value=0):
        self.id = pin_id
        self.mode = mode
        self._val = int(bool(value)) if value is not None else 0
        _log("pin_init", {"pin": self.id, "mode": mode, "pull": pull, "value": self._val})

    def value(self, v=None):
        if v is None:
            return self._val
        self._val = int(bool(v))
        _log("pin_write", {"pin": self.id, "value": self._val})
        return None

    def on(self):
        return self.value(1)

    def off(self):
        return self.value(0)


class PWM:
    def __init__(self, pin, freq=1000, duty=0, duty_u16=0):
        self.pin = pin.id if isinstance(pin, Pin) else pin
        self._freq = freq
        self._duty = duty_u16 if duty_u16 else duty
        _log("pwm_init", {"pin": self.pin, "freq": freq, "duty": self._duty})

    def freq(self, f=None):
        if f is None:
            return self._freq
        self._freq = int(f)
        _log("pwm_freq", {"pin": self.pin, "freq": self._freq})
        return None

    def duty(self, d=None):
        if d is None:
            return self._duty
        self._duty = int(d)
        _log("pwm_duty", {"pin": self.pin, "duty": self._duty})
        return None

    def duty_u16(self, d=None):
        return self.duty(d)


class ADC:
    def __init__(self, pin):
        self.pin = pin.id if isinstance(pin, Pin) else pin
        self._mock_val = 0

    def read(self):
        _log("adc_read", {"pin": self.pin, "value": self._mock_val})
        return self._mock_val

    def read_u16(self):
        return self.read()


class UART:
    def __init__(self, uart_id, baudrate=115200, **_kw):
        self.uart_id = uart_id
        _log("uart_init", {"uart": uart_id, "baudrate": baudrate})

    def write(self, data):
        text = data.decode("utf-8") if isinstance(data, (bytes, bytearray)) else str(data)
        _log("uart_write", {"uart": self.uart_id, "data": text[:200]})
        return len(text)


class _UTimeModule:
    def ticks_us(self):
        return _CLOCK_US

    def ticks_ms(self):
        return _CLOCK_US // 1000

    def ticks_diff(self, a, b):
        return a - b

    def sleep_us(self, us):
        global _CLOCK_US
        _CLOCK_US += max(0, int(us))

    def sleep_ms(self, ms):
        self.sleep_us(int(ms) * 1000)

    def sleep(self, sec):
        self.sleep_us(int(float(sec) * 1_000_000))


def install(out_trace_path):
    sys.modules["machine"] = sys.modules[__name__]
    sys.modules["utime"] = _UTimeModule()

    def dump():
        with open(out_trace_path, "w") as fh:
            json.dump({"events": _EVENTS, "virtual_time_us": _CLOCK_US}, fh)

    return dump
