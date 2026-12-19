package com.standread.android

import com.standread.android.data.EntitlementsState
import com.standread.android.data.PlaybackDecision
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class StandreadContractTest {
    @Test
    fun playbackDenialContainsNoUrl() {
        val raw = """{"allowed":false,"status":403,"streamId":"unauth","reason":"UNAUTHORIZED_BROADCAST_PROHIBITED"}"""
        val decision = PlaybackDecision.fromJson(raw)
        assertFalse(decision.allowed)
        assertEquals(403, decision.status)
        assertNull(decision.playbackUrl)
    }

    @Test
    fun entitlementsBillingIsFrozen() {
        val raw = """{"tier":"free","selfServiceUpgradeAllowed":false,"billingEnabled":false,"gateStatus":"FROZEN_PENDING_G10_G11_APPROVAL"}"""
        val state = EntitlementsState.fromJson(raw)
        assertFalse(state.billingEnabled)
        assertFalse(state.selfServiceUpgradeAllowed)
    }
}

