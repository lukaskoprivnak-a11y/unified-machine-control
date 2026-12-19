// CNC mode helpers for the trapezoid motion queue (feed hold replanning)
//
// Copyright (C) 2026  Lukáš Koprivňák
//
// This file may be distributed under the terms of the GNU GPLv3 license.
//
// Moves in the trapq whose steps have not been generated yet can still be
// changed. A feed hold reads those future moves, cuts the queue at a time
// after the last generated step and appends a deceleration along the same
// path instead.

#include <stddef.h> // offsetof
#include <stdlib.h> // free
#include "compiler.h" // __visible
#include "trapq.h" // struct move

// Copy future moves (ending after start_time) oldest first into 'p'
int __visible
trapq_cnc_extract_future(struct trapq *tq, struct pull_move *p, int max
                         , double start_time)
{
    struct move *head_sentinel = list_first_entry(&tq->moves, struct move
                                                  , node);
    struct move *tail_sentinel = list_last_entry(&tq->moves, struct move
                                                 , node);
    int res = 0;
    struct move *m;
    list_for_each_entry(m, &tq->moves, node) {
        if (m == head_sentinel || m == tail_sentinel)
            continue;
        if (m->print_time + m->move_t <= start_time)
            continue;
        if (res >= max)
            break;
        p->print_time = m->print_time;
        p->move_t = m->move_t;
        p->start_v = m->start_v;
        p->accel = 2. * m->half_accel;
        p->start_x = m->start_pos.x;
        p->start_y = m->start_pos.y;
        p->start_z = m->start_pos.z;
        p->x_r = m->axes_r.x;
        p->y_r = m->axes_r.y;
        p->z_r = m->axes_r.z;
        p++;
        res++;
    }
    return res;
}

// Remove all motion after cut_time (a move spanning it is shortened)
int __visible
trapq_cnc_truncate(struct trapq *tq, double cut_time)
{
    struct move *head_sentinel = list_first_entry(&tq->moves, struct move
                                                  , node);
    struct move *tail_sentinel = list_last_entry(&tq->moves, struct move
                                                 , node);
    int removed = 0;
    for (;;) {
        struct move *m = list_prev_entry(tail_sentinel, node);
        if (m == head_sentinel)
            break;
        if (m->print_time >= cut_time) {
            list_del(&m->node);
            free(m);
            removed++;
            continue;
        }
        if (m->print_time + m->move_t > cut_time)
            m->move_t = cut_time - m->print_time;
        break;
    }
    // Force the tail sentinel to be recalculated
    tail_sentinel->print_time = 0.;
    trapq_check_sentinels(tq);
    return removed;
}
