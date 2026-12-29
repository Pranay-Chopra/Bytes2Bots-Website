#include <ArduinoFake.h>
#include <stdio.h>
#include <stdlib.h>

using namespace fakeit;

extern void setup(void);
extern void loop(void);

struct Stim
{
    unsigned long t_ms;
    char kind;
    int pin;
    int val;
};

static const int max_ev = 10000;
static const int max_p = 64;
static const int max_st = 512;

static unsigned long t_ms = 0;
static FILE *fp = NULL;
static int ev = 0;
static Stim st[max_st];
static int n_st = 0;
static int st_i = 0;
static int dval[max_p];
static int dset[max_p];
static int aval[max_p];

static int cmp_st(const void *a, const void *b)
{
    const Stim *sa = (const Stim *)a;
    const Stim *sb = (const Stim *)b;
    if (sa->t_ms < sb->t_ms)
    {
        return -1;
    }
    if (sa->t_ms > sb->t_ms)
    {
        return 1;
    }
    return 0;
}

static void apply_st(unsigned long now_ms)
{
    while (st_i < n_st && st[st_i].t_ms <= now_ms)
    {
        int p = st[st_i].pin;
        if (p >= 0 && p < max_p)
        {
            if (st[st_i].kind == 'd')
            {
                dval[p] = st[st_i].val ? HIGH : LOW;
                dset[p] = 1;
            }
            else if (st[st_i].kind == 'a')
            {
                aval[p] = st[st_i].val;
            }
        }
        st_i++;
    }
}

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
    int tick_ms = 0;
    char buf[128];

    if (fgets(buf, sizeof(buf), stdin) != NULL)
    {
        sscanf(buf, "%d %d", &n, &tick_ms);
    }
    if (n < 1)
    {
        n = 1;
    }
    if (n > 5000)
    {
        n = 5000;
    }
    if (tick_ms < 0)
    {
        tick_ms = 0;
    }

    while (n_st < max_st && fgets(buf, sizeof(buf), stdin) != NULL)
    {
        unsigned long tm = 0;
        char k = 0;
        int p = 0;
        int v = 0;
        if (sscanf(buf, "%lu %c %d %d", &tm, &k, &p, &v) == 4)
        {
            st[n_st].t_ms = tm;
            st[n_st].kind = k;
            st[n_st].pin = p;
            st[n_st].val = v;
            n_st++;
        }
    }
    if (n_st > 1)
    {
        qsort(st, (size_t)n_st, sizeof(Stim), cmp_st);
    }

    fp = fopen("/out/trace.json", "w");
    if (fp != NULL)
    {
        fprintf(fp, "{\"events\":[");
    }

    ArduinoFakeReset();
    When(Method(ArduinoFake(), pinMode)).AlwaysDo([](uint8_t p, uint8_t m)
    {
        if (m == INPUT_PULLUP && p < max_p && !dset[p])
        {
            dval[p] = HIGH;
        }
        emit_pin("pin_mode", p, (int)m);
    });
    When(Method(ArduinoFake(), digitalWrite)).AlwaysDo([](uint8_t p, uint8_t v)
    {
        if (p < max_p)
        {
            dval[p] = v ? HIGH : LOW;
            dset[p] = 1;
        }
        emit_pin("digital_write", p, (int)v);
    });
    When(Method(ArduinoFake(), analogWrite)).AlwaysDo([](uint8_t p, int v)
    {
        if (p < max_p)
        {
            aval[p] = v;
        }
        emit_pin("analog_write", p, v);
    });
    When(Method(ArduinoFake(), digitalRead)).AlwaysDo([](uint8_t p)
    {
        apply_st(t_ms);
        return (p < max_p) ? dval[p] : LOW;
    });
    When(Method(ArduinoFake(), analogRead)).AlwaysDo([](uint8_t p)
    {
        apply_st(t_ms);
        return (p < max_p) ? aval[p] : 0;
    });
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
        if (t_ms > 3600000UL)
        {
            t_ms = 3600000UL;
        }
        apply_st(t_ms);
    });

    apply_st(0);
    setup();
    for (i = 0; i < n; i++)
    {
        unsigned long tgt = (unsigned long)(i + 1) * (unsigned long)tick_ms;
        apply_st(t_ms);
        loop();
        if (tick_ms > 0 && t_ms < tgt)
        {
            t_ms = tgt;
        }
    }

    if (fp != NULL)
    {
        fprintf(fp, "],\"virtual_time_ms\":%lu,\"loops\":%d}", t_ms, n);
        fclose(fp);
    }
    return 0;
}
