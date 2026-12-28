#include <ArduinoFake.h>
#include <stdio.h>

using namespace fakeit;

extern void setup(void);
extern void loop(void);

static unsigned long t_ms = 0;
static FILE *fp = NULL;
static int ev = 0;
static const int max_ev = 10000;

static void emit_pin(const char *k, uint8_t p, int v)
{
    if (fp == NULL || ev >= max_ev)
    {
        return;
    }
    if (ev > 0)
    {
        fprintf(fp, ",");
    }
    fprintf(fp, "{\"t_ms\":%lu,\"kind\":\"%s\",\"pin\":%u,\"value\":%d}", t_ms, k, p, v);
    ev++;
}

int main(void)
{
    int i;
    int n = 20;

    fp = fopen("/out/trace.json", "w");
    if (fp != NULL)
    {
        fprintf(fp, "{\"events\":[");
    }

    ArduinoFakeReset();
    When(Method(ArduinoFake(), pinMode)).AlwaysDo([](uint8_t p, uint8_t m)
    {
        emit_pin("pin_mode", p, (int)m);
    });
    When(Method(ArduinoFake(), digitalWrite)).AlwaysDo([](uint8_t p, uint8_t v)
    {
        emit_pin("digital_write", p, (int)v);
    });
    When(Method(ArduinoFake(), analogWrite)).AlwaysDo([](uint8_t p, int v)
    {
        emit_pin("analog_write", p, v);
    });
    When(Method(ArduinoFake(), digitalRead)).AlwaysReturn(LOW);
    When(Method(ArduinoFake(), analogRead)).AlwaysReturn(0);
    When(Method(ArduinoFake(), millis)).AlwaysDo([]()
    {
        return t_ms;
    });
    When(Method(ArduinoFake(), micros)).AlwaysDo([]()
    {
        return t_ms * 1000UL;
    });
    When(Method(ArduinoFake(), delay)).AlwaysDo([](unsigned long ms)
    {
        t_ms += ms;
    });

    setup();
    for (i = 0; i < n; i++)
    {
        loop();
    }

    if (fp != NULL)
    {
        fprintf(fp, "],\"virtual_time_ms\":%lu,\"loops\":%d}", t_ms, n);
        fclose(fp);
    }
    return 0;
}
